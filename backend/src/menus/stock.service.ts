import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { RedisService } from '../db/redis.service';
import { Dish } from './entities/dish.entity';

/** Statuses in which an order holds on to its portions. */
const PAID = [
  'CONFIRMED',
  'PARTIALLY_COLLECTED',
  'COLLECTED',
  'PARTIALLY_REFUNDED',
];
const COMMITTED = ['PENDING', ...PAID];

const LOW_STOCK = 15;

/**
 * When a connection breaks, the Redis client sends unanswered commands again,
 * although Redis may have run them. Each change therefore leaves a mark, and
 * a change whose mark is there is not made twice. The client gives up long
 * before the marks expire.
 */
const MARK_SECONDS = 300;
const markOf = () => `dish:change:${randomUUID()}`;

/** Takes portions only if enough are left. -1: no counter, -2: too few. */
const RESERVE = `
  if redis.call('EXISTS', KEYS[2]) == 1 then
    return math.max(0, tonumber(redis.call('GET', KEYS[1]) or 0))
  end
  local current = redis.call('GET', KEYS[1])
  if not current then return -1 end
  if tonumber(current) < tonumber(ARGV[1]) then return -2 end
  redis.call('SET', KEYS[2], 1, 'EX', ARGV[2])
  return redis.call('DECRBY', KEYS[1], ARGV[1])`;

/** Without a counter there is nothing to add to: it is rebuilt when read. */
const ADD = `
  if redis.call('EXISTS', KEYS[1]) == 0 then return -1 end
  if not redis.call('SET', KEYS[2], 1, 'EX', ARGV[2], 'NX') then return -1 end
  return redis.call('INCRBY', KEYS[1], ARGV[1])`;

const keyOf = (dishId: string) => `dish:availability:${dishId}`;

/** The orders in the database leave too few portions of these dishes. */
export class InsufficientPortionsError extends BadRequestException {
  constructor(
    readonly dishIds: string[],
    name = 'Selected dish',
  ) {
    super(`Insufficient portions left for dish: ${name}`);
  }
}

/**
 * Counts the portions left of each dish on the active menu. Redis holds the
 * live number and turns most buyers away quickly. It can be wrong after a
 * crash, so the orders in PostgreSQL have the last word: see claim().
 */
@Injectable()
export class StockService {
  private readonly logger = new Logger(StockService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly redisService: RedisService,
  ) {}

  /** Portions held by paid orders and by orders waiting for payment. */
  countCommitted(dishId: string, manager?: EntityManager): Promise<number> {
    return this.countPortions(dishId, COMMITTED, manager);
  }

  countPaid(dishId: string): Promise<number> {
    return this.countPortions(dishId, PAID);
  }

  async remaining(dish: Dish): Promise<number> {
    if (dish.salesStopped) return 0;
    const redis = this.redisService.getClient();
    const live = Number((await redis.get(keyOf(dish.id))) ?? NaN);
    if (!Number.isNaN(live)) return Math.max(0, live);

    const left = dish.preparedQuantity - (await this.countCommitted(dish.id));
    // NX: a counter that appeared meanwhile may already hold a reservation.
    await redis.set(keyOf(dish.id), Math.max(0, left), 'NX');
    return Math.max(0, Number(await redis.get(keyOf(dish.id))));
  }

  async reserve(dishId: string, quantity: number): Promise<number> {
    const redis = this.redisService.getClient();
    const mark = markOf();
    const reserve = async () =>
      Number(
        await redis.eval(
          RESERVE,
          2,
          keyOf(dishId),
          mark,
          quantity,
          MARK_SECONDS,
        ),
      );

    let left = await reserve();
    if (left === -1) {
      const dish = await this.dataSource.manager.findOne(Dish, {
        where: { id: dishId },
        relations: { menu: true },
      });
      if (!dish) {
        throw new NotFoundException(`Dish with ID ${dishId} not found`);
      }
      if (!dish.menu.isActive) {
        throw new BadRequestException('Dish is not on an active menu');
      }
      await this.remaining(dish);
      left = await reserve();
    }
    if (left < 0) {
      const dish = await this.dataSource.manager.findOneBy(Dish, {
        id: dishId,
      });
      throw new BadRequestException(
        `Insufficient portions left for dish: ${dish?.name ?? 'Selected dish'}`,
      );
    }
    await this.syncFlags(dishId);
    return left;
  }

  /**
   * Checks the menu and the portions against the saved orders, inside the
   * transaction that saves a new one. Orders for the same dish wait for each
   * other here, and the menu cannot be replaced until the order is saved.
   */
  async claim(
    manager: EntityManager,
    items: Array<{ dishId: string; quantity: number }>,
  ): Promise<void> {
    const wanted = new Map<string, number>();
    for (const { dishId, quantity } of items) {
      wanted.set(dishId, (wanted.get(dishId) ?? 0) + quantity);
    }
    const ids = [...wanted.keys()];
    const dishes = await manager.query<
      Array<{
        id: string;
        name: string;
        prepared: number;
        stopped: boolean;
        active: boolean;
      }>
    >(
      `SELECT dish.id, dish.name, dish.prepared_quantity AS prepared,
              dish.sales_stopped AS stopped, menu.is_active AS active
       FROM dishes dish JOIN menus menu ON menu.id = dish.menu_id
       WHERE dish.id = ANY($1) ORDER BY dish.id
       FOR NO KEY UPDATE OF dish FOR SHARE OF menu`,
      [ids],
    );
    const gone = dishes.find(({ active }) => !active);
    if (gone || dishes.length < ids.length) {
      throw new BadRequestException(
        `${gone?.name ?? 'Selected dish'} is no longer on the menu`,
      );
    }
    const short: typeof dishes = [];
    for (const dish of dishes) {
      const committed = await this.countPortions(dish.id, COMMITTED, manager);
      if (dish.stopped || committed + wanted.get(dish.id)! > dish.prepared) {
        short.push(dish);
      }
    }
    if (short.length > 0) {
      throw new InsufficientPortionsError(
        short.map(({ id }) => id),
        short[0].name,
      );
    }
  }

  /** Adds portions back, or new ones, to a dish that is being counted. */
  async add(dishId: string, quantity: number): Promise<void> {
    const redis = this.redisService.getClient();
    await redis.eval(ADD, 2, keyOf(dishId), markOf(), quantity, MARK_SECONDS);
    await this.syncFlags(dishId);
  }

  async set(dishId: string, quantity: number): Promise<void> {
    await this.redisService.getClient().set(keyOf(dishId), quantity);
  }

  async forget(dishId: string): Promise<void> {
    await this.redisService.getClient().del(keyOf(dishId));
  }

  /**
   * Copies "sold out" and "running low" to the dish. The counter is read while
   * the dish is locked, so whoever writes last writes the latest number.
   *
   * A failure is only logged. The counter has changed by now, and an error
   * would tell the caller that it has not. The next change sets the flags.
   */
  private async syncFlags(dishId: string): Promise<void> {
    try {
      await this.dataSource.transaction(async (manager) => {
        const dish = await manager.findOne(Dish, {
          where: { id: dishId },
          lock: { mode: 'pessimistic_write' },
        });
        const live = await this.redisService.getClient().get(keyOf(dishId));
        if (!dish || live === null) return;
        applyStock(dish, Number(live));
        await manager.save(dish);
      });
    } catch (error) {
      this.logger.warn(
        `Could not update the flags of dish ${dishId}: ${(error as Error).message}`,
      );
    }
  }

  private async countPortions(
    dishId: string,
    statuses: string[],
    db: Pick<EntityManager, 'query'> = this.dataSource,
  ): Promise<number> {
    const [{ total }] = await db.query<Array<{ total: number }>>(
      `SELECT COALESCE(SUM(item.quantity), 0)::int AS total
       FROM order_items item JOIN orders o ON o.id = item.order_id
       WHERE item.dish_id = $1 AND item.status <> 'REFUNDED'
         AND o.status = ANY($2)`,
      [dishId, statuses],
    );
    return total;
  }
}

/** Sets the flags of a dish that has this many portions left. */
export function applyStock(dish: Dish, left: number): void {
  const now = new Date();
  const soldOut = dish.salesStopped || left <= 0;
  dish.isSoldOut = soldOut;
  dish.soldOutAt = soldOut ? (dish.soldOutAt ?? now) : null;
  dish.lowStockAt =
    !soldOut && left <= LOW_STOCK ? (dish.lowStockAt ?? now) : null;
}
