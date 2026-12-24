import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Interval, SchedulerRegistry } from '@nestjs/schedule';
import { randomInt, randomUUID } from 'crypto';
import { DataSource, EntityManager } from 'typeorm';
import { Dish } from '../menus/entities/dish.entity';
import { MenusService } from '../menus/menus.service';
import { StockService } from '../menus/stock.service';
import { OrdersService } from '../orders/orders.service';
import { PaymentsService } from '../payments/payments.service';
import { WalletService } from '../payments/wallet.service';
import { END_OF_DAY_REFUNDS, RefundService } from '../refund/refund.service';
import { PlannedOrder, planDay, SAMPLE_MENU } from './sample-days';
import {
  DEMO_DOMAIN,
  NO_PHONE,
  SAMPLE_DOMAIN,
  SAMPLE_STUDENTS,
  STAFF,
  staffEmail,
  StaffName,
  VISITOR_DOMAIN,
} from './sample-people';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

const HISTORY_DAYS = 28;
/** Sample orders in the kitchen while somebody is looking. */
const KITCHEN_ORDERS = 5;
const WATCHED_FOR = 30 * MINUTE;

const FINISHED = `('COLLECTED', 'REFUNDED', 'PARTIALLY_REFUNDED', 'FAILED',
                   'EXPIRED')`;

/** The date on the cafeteria's clock, as YYYY-MM-DD. */
const dateOf = (time: number) =>
  new Date(time).toLocaleDateString('en-CA', { timeZone: 'Africa/Nairobi' });

/**
 * Keeps the public demo looking like a cafeteria in use, and clears up after
 * its visitors. It exists only in demo mode.
 *
 * The menu on sale keeps its dishes from day to day, because a new menu would
 * empty the order a visitor is putting together. Only finished sales move to
 * a menu for the day that is over.
 */
@Injectable()
export class DemoDataService implements OnApplicationBootstrap {
  private readonly logger = new Logger(DemoDataService.name);
  private readonly cryptoKey: string;
  private queue: Promise<unknown> = Promise.resolve();
  private watchedUntil = 0;

  constructor(
    private readonly db: DataSource,
    private readonly menus: MenusService,
    private readonly stock: StockService,
    private readonly orders: OrdersService,
    private readonly payments: PaymentsService,
    private readonly wallet: WalletService,
    private readonly refunds: RefundService,
    private readonly scheduler: SchedulerRegistry,
    config: ConfigService,
  ) {
    this.cryptoKey = config.getOrThrow<string>('pgcrypto.key');
  }

  async onApplicationBootstrap(): Promise<void> {
    await this.refuseRealAccounts();
    // It would refund a visitor who is waiting for lunch at midnight. Orders
    // that nobody collects are refunded after two hours instead.
    this.scheduler.deleteCronJob(END_OF_DAY_REFUNDS);
    await this.inTurn(async () => {
      await this.addPeople();
      await this.bringUpToDate(HISTORY_DAYS);
      await this.restoreMenu();
    });
    this.logger.log('The demo is ready');
  }

  @Interval('demo-upkeep', MINUTE)
  upkeep(): Promise<void> {
    return this.quietly(async () => {
      const newDay = await this.isNewDay();
      await this.bringUpToDate(newDay ? HISTORY_DAYS : 0);
      await this.finishOldOrders();
      await this.removeOldVisitors();
      await this.refillSoldOut();
      if (Date.now() < this.watchedUntil) await this.cookSomething(1);
    });
  }

  /** Undoes the prices and portions that visitors have changed. */
  @Interval('demo-menu-reset', 120 * MINUTE)
  resetMenu(): Promise<void> {
    return this.quietly(() => this.restoreMenu());
  }

  /** Puts orders in the kitchen before a visitor gets there. */
  visitorArrived(): Promise<void> {
    this.watchedUntil = Date.now() + WATCHED_FOR;
    return this.quietly(() => this.cookSomething(KITCHEN_ORDERS));
  }

  /** One job at a time, so two of them never add the same thing. */
  private inTurn<T>(work: () => Promise<T>): Promise<T> {
    const turn = this.queue.then(work);
    this.queue = turn.catch(() => undefined);
    return turn;
  }

  private quietly(work: () => Promise<void>): Promise<void> {
    return this.inTurn(work).catch((error: Error) =>
      this.logger.error(`Demo upkeep failed: ${error.message}`),
    );
  }

  /** Anyone can sign in as an admin here, so real people must not be in it. */
  private async refuseRealAccounts(): Promise<void> {
    const real = await this.db.query<object[]>(
      'SELECT 1 FROM users WHERE email NOT LIKE $1 LIMIT 1',
      [`%.${DEMO_DOMAIN}`],
    );
    if (real.length > 0) {
      throw new Error(
        'DEMO_MODE needs a database of its own. This one has other accounts.',
      );
    }
  }

  private async addPeople(): Promise<void> {
    await this.db.transaction(async (manager) => {
      const add = async (person: {
        email: string;
        role: string;
        fullName: string;
      }): Promise<string | undefined> => {
        const [user] = await manager.query<Array<{ id: string }>>(
          // No password has this hash, so nobody can sign in with one.
          `INSERT INTO users (email, password_hash, role, full_name, phone_number)
           VALUES ($1, 'none', $2, pgp_sym_encrypt($3, $5),
                   pgp_sym_encrypt($4, $5))
           ON CONFLICT (email) DO NOTHING RETURNING id`,
          [
            person.email,
            person.role,
            person.fullName,
            NO_PHONE,
            this.cryptoKey,
          ],
        );
        return user?.id;
      };
      for (const name of Object.keys(STAFF) as StaffName[]) {
        const person = STAFF[name];
        const id = await add({ ...person, email: staffEmail(name) });
        if (id && 'stationNumber' in person) {
          await manager.query(
            'INSERT INTO cashiers (id, station_number) VALUES ($1, $2)',
            [id, person.stationNumber],
          );
        }
        if (id && 'department' in person) {
          await manager.query(
            'INSERT INTO administrators (id, department) VALUES ($1, $2)',
            [id, person.department],
          );
        }
      }
      for (const student of SAMPLE_STUDENTS) {
        const id = await add({ ...student, role: 'Student' });
        if (!id) continue;
        await manager.query(
          'INSERT INTO students (id, student_number) VALUES ($1, $2)',
          [id, student.studentNumber],
        );
      }
    });
  }

  private async isNewDay(): Promise<boolean> {
    const menu = await this.liveMenu(this.db.manager);
    return menu?.date !== dateOf(Date.now());
  }

  private async liveMenu(manager: EntityManager) {
    const [menu] = await manager.query<
      Array<{ id: string; date: string } | undefined>
    >('SELECT id, publish_date::text AS date FROM menus WHERE is_active');
    return menu;
  }

  /** Starts today if it is new, and adds the sample orders due by now. */
  private async bringUpToDate(days: number): Promise<void> {
    const now = Date.now();
    await this.db.transaction((manager) => this.startDay(manager, dateOf(now)));
    for (let ago = days; ago >= 0; ago--) {
      await this.db.transaction((manager) =>
        this.fillDay(manager, dateOf(now - ago * DAY), ago === 0),
      );
    }
    if (days === 0) return;
    await this.db.transaction(async (manager) => {
      await this.forgetBefore(manager, dateOf(now - days * DAY));
      await this.addCalendar(manager, now);
    });
  }

  private async startDay(manager: EntityManager, today: string) {
    const live = await this.liveMenu(manager);
    if (!live) {
      const [{ id }] = await manager.query<Array<{ id: string }>>(
        `INSERT INTO menus (publish_date, is_active) VALUES ($1, true)
         RETURNING id`,
        [today],
      );
      await this.addDishes(manager, id, (dish) => dish.preparedQuantity);
      return;
    }
    if (live.date === today) return;

    // Orders lock dishes in this order too, and wait until this is saved.
    const dishes = await manager.query<Array<{ id: string }>>(
      'SELECT id FROM dishes WHERE menu_id = $1 ORDER BY id FOR UPDATE',
      [live.id],
    );
    await manager.query('UPDATE menus SET publish_date = $2 WHERE id = $1', [
      live.id,
      today,
    ]);
    const [{ id: past }] = await manager.query<Array<{ id: string }>>(
      'INSERT INTO menus (publish_date) VALUES ($1) RETURNING id',
      [live.date],
    );
    for (const { id } of dishes) {
      const [copy] = await manager.query<Array<{ id: string }>>(
        `INSERT INTO dishes (menu_id, name, description, price, dietary_tags,
                             prepared_quantity, created_at)
         SELECT $2, name, description, price, dietary_tags, prepared_quantity,
                created_at
         FROM dishes WHERE id = $1 RETURNING id`,
        [id, past],
      );
      // Prepared falls by what was sold, so the portions left stay the same.
      await manager.query(
        `WITH moved AS (
           UPDATE order_items item SET dish_id = $2 FROM orders o
           WHERE o.id = item.order_id AND item.dish_id = $1
             AND o.status IN ${FINISHED}
             AND o.created_at < ($3::date::timestamp AT TIME ZONE 'Africa/Nairobi')
           RETURNING item.quantity, item.status, o.status AS order_status
         )
         UPDATE dishes SET prepared_quantity = prepared_quantity - (
           SELECT COALESCE(SUM(quantity), 0) FROM moved
           WHERE status <> 'REFUNDED'
             AND order_status IN ('COLLECTED', 'PARTIALLY_REFUNDED'))
         WHERE id = $1`,
        [id, copy.id, today],
      );
    }
  }

  private async addDishes(
    manager: EntityManager,
    menuId: string,
    prepared: (dish: (typeof SAMPLE_MENU)[number]) => number,
  ): Promise<void> {
    for (const [index, dish] of SAMPLE_MENU.entries()) {
      // The menu lists dishes by creation time, so each is a second apart.
      await manager.query(
        `INSERT INTO dishes (menu_id, name, description, price, dietary_tags,
                             prepared_quantity, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, now() - $7 * interval '1 second')`,
        [
          menuId,
          dish.name,
          dish.description,
          dish.price,
          dish.dietaryTags,
          prepared(dish),
          SAMPLE_MENU.length - index,
        ],
      );
    }
  }

  /** Adds the planned orders of a day that are over and not there yet. */
  private async fillDay(
    manager: EntityManager,
    date: string,
    isToday: boolean,
  ): Promise<void> {
    const planned = planDay(date, SAMPLE_STUDENTS.length).filter(
      ({ closedAt }) => closedAt.getTime() < Date.now(),
    );
    const known = await manager.query<Array<{ id: string }>>(
      'SELECT id FROM orders WHERE id = ANY($1)',
      [planned.map(({ id }) => id)],
    );
    const missing = planned.filter(
      ({ id }) => !known.some((order) => order.id === id),
    );

    if (!isToday) {
      const [menu] = await manager.query<Array<{ id: string }>>(
        `INSERT INTO menus (publish_date) VALUES ($1)
         ON CONFLICT (publish_date) DO NOTHING RETURNING id`,
        [date],
      );
      // What was left over. The orders add what was sold.
      if (menu) {
        await this.addDishes(manager, menu.id, (dish) =>
          Math.ceil(dish.preparedQuantity / 8),
        );
      }
    }
    if (missing.length > 0) await this.addOrders(manager, date, missing);
  }

  private async addOrders(
    manager: EntityManager,
    date: string,
    orders: PlannedOrder[],
  ): Promise<void> {
    const dishes = await manager.query<Array<{ id: string; name: string }>>(
      `SELECT dish.id, dish.name FROM dishes dish
       JOIN menus menu ON menu.id = dish.menu_id
       WHERE menu.publish_date = $1 ORDER BY dish.id`,
      [date],
    );
    const people = await manager.query<Array<{ id: string; email: string }>>(
      'SELECT id, email FROM users WHERE email = ANY($1)',
      [[staffEmail('cashier'), ...SAMPLE_STUDENTS.map(({ email }) => email)]],
    );
    const personOf = (email: string) =>
      people.find((person) => person.email === email)!.id;

    const rows = orders.map((order) => ({
      ...order,
      user:
        order.student === null
          ? null
          : personOf(SAMPLE_STUDENTS[order.student].email),
      cashier: order.student === null ? personOf(staffEmail('cashier')) : null,
      receipt:
        order.method === 'MPESA' && order.status !== 'FAILED'
          ? `SIM${order.id.slice(0, 7).toUpperCase()}`
          : null,
    }));
    const items = orders.flatMap((order) =>
      order.items.map((item) => ({
        ...item,
        order: order.id,
        dishId: dishes.find(({ name }) => name === item.dish)?.id,
        status: order.status,
      })),
    );
    const ROWS = `jsonb_to_recordset($1::jsonb) AS row(
      id uuid, "user" uuid, cashier uuid, total numeric, points int,
      status text, method text, receipt text, "failureReason" text,
      "createdAt" timestamptz, "paidAt" timestamptz, "closedAt" timestamptz)`;
    const json = JSON.stringify(rows);

    await manager.query(
      `INSERT INTO orders (id, user_id, placed_by, total_amount, status,
                           points_redeemed, created_at, updated_at)
       SELECT id, "user", cashier, total, status, points, "createdAt",
              "closedAt"
       FROM ${ROWS}`,
      [json],
    );
    await manager.query(
      `INSERT INTO order_items (id, order_id, dish_id, quantity, unit_price,
                                status, created_at, updated_at)
       SELECT row.id, "order", "dishId", quantity, price,
              CASE WHEN o.status IN ('COLLECTED', 'REFUNDED') THEN o.status
                   ELSE 'PENDING' END,
              o.created_at, o.updated_at
       FROM jsonb_to_recordset($1::jsonb) AS row(
              id uuid, "order" uuid, "dishId" uuid, quantity int, price numeric)
       JOIN orders o ON o.id = row."order"`,
      [JSON.stringify(items)],
    );
    await manager.query(
      `INSERT INTO payments (order_id, user_id, amount, kind, method, status,
                             receipt_number, failure_reason, created_at,
                             updated_at)
       SELECT id, "user", total, 'ORDER', method,
              CASE status WHEN 'FAILED' THEN 'FAILED' ELSE 'COMPLETED' END,
              receipt, "failureReason", "createdAt", "paidAt"
       FROM ${ROWS} WHERE status <> 'EXPIRED'
       UNION ALL
       SELECT id, "user", total, 'REFUND', 'WALLET', 'COMPLETED', NULL, NULL,
              "closedAt", "closedAt"
       FROM ${ROWS} WHERE status = 'REFUNDED'`,
      [json],
    );
    // A balance is always the sum of its entries.
    await manager.query(
      `WITH entries AS (
         INSERT INTO wallet_entries (user_id, amount, idempotency_key, created_at)
         SELECT "user", total, 'demo-topup:' || id, "createdAt"
         FROM ${ROWS} WHERE method = 'WALLET' AND status <> 'EXPIRED'
         UNION ALL
         SELECT "user", -total, 'demo-order:' || id, "paidAt"
         FROM ${ROWS} WHERE method = 'WALLET' AND status <> 'EXPIRED'
         UNION ALL
         SELECT "user", total, 'refund:' || id, "closedAt"
         FROM ${ROWS} WHERE status = 'REFUNDED'
         RETURNING user_id, amount
       )
       INSERT INTO wallets (user_id, balance)
       SELECT user_id, SUM(amount) FROM entries GROUP BY user_id
       ON CONFLICT (user_id) DO UPDATE
         SET balance = wallets.balance + EXCLUDED.balance`,
      [json],
    );
    await this.addPoints(
      manager,
      rows.filter(({ user, status }) => user && status === 'COLLECTED'),
    );

    // Prepared grows by what was sold, so the portions left stay the same.
    for (const { id } of dishes) {
      const sold = items
        .filter((item) => item.dishId === id && item.status === 'COLLECTED')
        .reduce((sum, { quantity }) => sum + quantity, 0);
      if (sold === 0) continue;
      await manager.query(
        `UPDATE dishes SET prepared_quantity = prepared_quantity + $2
         WHERE id = $1`,
        [id, sold],
      );
    }
  }

  /** The database adds points when an order changes, not when it is new. */
  private async addPoints(
    manager: EntityManager,
    orders: Array<{
      id: string;
      user: string | null;
      total: number;
      points: number;
      createdAt: Date;
      closedAt: Date;
    }>,
  ): Promise<void> {
    const entries = orders.flatMap((order) => [
      {
        user: order.user,
        order: order.id,
        amount: Math.floor(order.total / 10),
        type: 'EARN',
        at: order.closedAt,
      },
      ...(order.points > 0
        ? [
            {
              user: order.user,
              order: order.id,
              amount: -order.points,
              type: 'REDEEM',
              at: order.createdAt,
            },
          ]
        : []),
    ]);
    if (entries.length === 0) return;
    await manager.query(
      `WITH entry AS (
         SELECT * FROM jsonb_to_recordset($1::jsonb) AS row(
           "user" uuid, "order" text, amount int, type text, at timestamptz)
       ), account AS (
         INSERT INTO loyalty_accounts AS old (student_id, points_balance)
         SELECT "user", SUM(amount) FROM entry GROUP BY "user"
         ON CONFLICT (student_id) DO UPDATE
           SET points_balance = old.points_balance + EXCLUDED.points_balance
         RETURNING id, student_id
       )
       INSERT INTO loyalty_transactions (loyalty_account_id, amount,
                                         transaction_type, reference_id,
                                         created_at)
       SELECT account.id, amount, type, "order", at
       FROM entry JOIN account ON account.student_id = entry."user"`,
      [JSON.stringify(entries)],
    );
  }

  private async forgetBefore(
    manager: EntityManager,
    date: string,
  ): Promise<void> {
    await manager.query(
      `DELETE FROM orders
       WHERE created_at < ($1::date::timestamp AT TIME ZONE 'Africa/Nairobi')`,
      [date],
    );
    await manager.query(
      `DELETE FROM menus menu
       WHERE publish_date < $1 AND NOT is_active AND NOT EXISTS (
         SELECT 1 FROM dishes dish JOIN order_items item ON item.dish_id = dish.id
         WHERE dish.menu_id = menu.id)`,
      [date],
    );
    await manager.query(
      `DELETE FROM audit_logs WHERE changed_at < now() - INTERVAL '1 day'`,
    );
  }

  private async addCalendar(
    manager: EntityManager,
    now: number,
  ): Promise<void> {
    await manager.query('DELETE FROM academic_events');
    await manager.query(
      `INSERT INTO academic_events (name, event_type, start_date, end_date)
       VALUES ('Mid-term break', 'SEMESTER_BREAK', $1, $2),
              ('Exam week', 'EXAM_WEEK', $3, $4)`,
      [
        dateOf(now - 17 * DAY),
        dateOf(now - 15 * DAY),
        dateOf(now + 9 * DAY),
        dateOf(now + 13 * DAY),
      ],
    );
  }

  private async liveDishes(): Promise<Dish[]> {
    const menu = await this.liveMenu(this.db.manager);
    return menu ? this.db.manager.findBy(Dish, { menuId: menu.id }) : [];
  }

  private async restoreMenu(): Promise<void> {
    for (const dish of await this.liveDishes()) {
      const sample = SAMPLE_MENU.find(({ name }) => name === dish.name);
      if (!sample) continue;
      const left = await this.stock.remaining(dish);
      await this.menus.editDish(dish.id, {
        price: sample.price,
        addedQuantity: sample.preparedQuantity - left,
      });
    }
  }

  /** A demo with nothing left to order is no use to the next visitor. */
  private async refillSoldOut(): Promise<void> {
    for (const dish of await this.liveDishes()) {
      const since = dish.soldOutAt?.getTime() ?? Infinity;
      if (Date.now() - since < 10 * MINUTE) continue;
      const sample = SAMPLE_MENU.find(({ name }) => name === dish.name);
      await this.menus.editDish(dish.id, {
        addedQuantity: sample?.preparedQuantity ?? 10,
      });
    }
  }

  /** Orders that nobody in the kitchen or at the counter has touched. */
  private async finishOldOrders(): Promise<void> {
    await this.db.transaction(async (manager) => {
      const [orders] = await manager.query<[Array<{ id: string }>, number]>(
        `UPDATE orders SET status = 'COLLECTED', updated_at = now()
         WHERE status IN ('CONFIRMED', 'PARTIALLY_COLLECTED')
           AND created_at < now() - INTERVAL '25 minutes'
           AND (user_id IS NULL OR user_id IN
                (SELECT id FROM users WHERE email LIKE $1))
         RETURNING id`,
        [`%@${SAMPLE_DOMAIN}`],
      );
      await manager.query(
        `UPDATE order_items SET status = 'COLLECTED', updated_at = now()
         WHERE order_id = ANY($1) AND status = 'PENDING'`,
        [orders.map(({ id }) => id)],
      );
    });

    const forgotten = await this.db.query<Array<{ id: string }>>(
      `SELECT id FROM orders
       WHERE status IN ('CONFIRMED', 'PARTIALLY_COLLECTED')
         AND created_at < now() - INTERVAL '2 hours'`,
    );
    for (const { id } of forgotten) {
      // Refused if somebody collected it just now.
      await this.refunds
        .refundSingleOrder(id)
        .catch((error: Error) =>
          this.logger.warn(`Order ${id} was not refunded: ${error.message}`),
        );
    }
  }

  /** A sign-in lasts a day, so nobody can still be using these accounts. */
  private async removeOldVisitors(): Promise<void> {
    await this.db.transaction(async (manager) => {
      const visitors = await manager.query<Array<{ id: string }>>(
        `SELECT id FROM users
         WHERE email LIKE $1 AND created_at < now() - INTERVAL '25 hours'`,
        [`%@${VISITOR_DOMAIN}`],
      );
      if (visitors.length === 0) return;
      const ids = [visitors.map(({ id }) => id)];
      await manager.query('DELETE FROM orders WHERE user_id = ANY($1)', ids);
      await manager.query('DELETE FROM payments WHERE user_id = ANY($1)', ids);
      await manager.query('DELETE FROM users WHERE id = ANY($1)', ids);
    });
  }

  /** Places real orders, so stock, live updates and codes all work. */
  private async cookSomething(most: number): Promise<void> {
    const [{ open }] = await this.db.query<[{ open: number }]>(
      `SELECT COUNT(*)::int AS open FROM orders o JOIN users u ON u.id = o.user_id
       WHERE o.status IN ('CONFIRMED', 'PARTIALLY_COLLECTED')
         AND u.email LIKE $1`,
      [`%@${SAMPLE_DOMAIN}`],
    );
    const wanted = Math.min(most, KITCHEN_ORDERS - open);
    for (let index = 0; index < wanted; index++) {
      // The first ones look as if they had been waiting for a while.
      await this.placeOrder(most > 1 ? (wanted - index) * 2.5 : 0);
    }
  }

  private async placeOrder(minutesAgo: number): Promise<void> {
    const dishes: Dish[] = [];
    for (const dish of await this.liveDishes()) {
      // The last portions are left for visitors.
      if ((await this.stock.remaining(dish)) > 5) dishes.push(dish);
    }
    if (dishes.length === 0) return;
    const first = dishes[randomInt(dishes.length)];
    const second = dishes[randomInt(dishes.length)];
    const chosen = first === second ? [first] : [first, second];
    const { email } = SAMPLE_STUDENTS[randomInt(SAMPLE_STUDENTS.length)];
    const [{ id: userId }] = await this.db.query<[{ id: string }]>(
      'SELECT id FROM users WHERE email = $1',
      [email],
    );
    const total = chosen.reduce((sum, { price }) => sum + Number(price), 0);
    await this.db.transaction((manager) =>
      this.wallet.credit(manager, userId, total, `demo-topup:${randomUUID()}`),
    );
    const { id } = await this.orders.createOrder(userId, {
      items: chosen.map((dish) => ({ dishId: dish.id, quantity: 1 })),
    });
    await this.payments.processPayment(userId, id, 'WALLET', true);
    if (minutesAgo === 0) return;
    for (const [table, column] of [
      ['orders', 'id'],
      ['payments', 'order_id'],
    ]) {
      await this.db.query(
        `UPDATE ${table}
         SET created_at = created_at - $2 * INTERVAL '1 minute',
             updated_at = updated_at - $2 * INTERVAL '1 minute'
         WHERE ${column} = $1`,
        [id, minutesAgo],
      );
    }
  }
}
