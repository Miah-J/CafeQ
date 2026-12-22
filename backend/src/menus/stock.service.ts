import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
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

/** Takes portions only if enough are left. -1: no counter, -2: too few. */
const RESERVE = `
  local current = redis.call('GET', KEYS[1])
  if not current then return -1 end
  if tonumber(current) < tonumber(ARGV[1]) then return -2 end
  return redis.call('DECRBY', KEYS[1], ARGV[1])`;

/** Without a counter there is nothing to add to: it is rebuilt when read. */
const ADD = `
  if redis.call('EXISTS', KEYS[1]) == 0 then return -1 end
  return redis.call('INCRBY', KEYS[1], ARGV[1])`;

const keyOf = (dishId: string) => `dish:availability:${dishId}`;

/**
 * Counts the portions left of each dish on the active menu. Redis holds the
 * live number, and the orders in PostgreSQL are what it is rebuilt from.
 */
@Injectable()
export class StockService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly redisService: RedisService,
  ) {}

  /** Portions held by paid orders and by orders waiting for payment. */
  countCommitted(dishId: string): Promise<number> {
    return this.countPortions(dishId, COMMITTED);
  }

  countPaid(dishId: string): Promise<number> {
    return this.countPortions(dishId, PAID);
  }

  async remaining(dish: Dish): Promise<number> {
    const redis = this.redisService.getClient();
    const live = Number((await redis.get(keyOf(dish.id))) ?? NaN);
    if (!Number.isNaN(live)) return live;

    const left = dish.isSoldOut
      ? 0
      : dish.preparedQuantity - (await this.countCommitted(dish.id));
    // NX: a counter that appeared meanwhile may already hold a reservation.
    await redis.set(keyOf(dish.id), Math.max(0, left), 'NX');
    return Number(await redis.get(keyOf(dish.id)));
  }

  async reserve(dishId: string, quantity: number): Promise<number> {
    const redis = this.redisService.getClient();
    const reserve = async () =>
      Number(await redis.eval(RESERVE, 1, keyOf(dishId), quantity));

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

  /** Adds portions back, or new ones, to a dish that is being counted. */
  async add(dishId: string, quantity: number): Promise<void> {
    const redis = this.redisService.getClient();
    await redis.eval(ADD, 1, keyOf(dishId), quantity);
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
   */
  private async syncFlags(dishId: string): Promise<void> {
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
  }

  private async countPortions(
    dishId: string,
    statuses: string[],
  ): Promise<number> {
    const [{ total }] = await this.dataSource.query<Array<{ total: number }>>(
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
  dish.isSoldOut = left <= 0;
  dish.soldOutAt = left <= 0 ? (dish.soldOutAt ?? now) : null;
  dish.lowStockAt =
    left > 0 && left <= LOW_STOCK ? (dish.lowStockAt ?? now) : null;
}
