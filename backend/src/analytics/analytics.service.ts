import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Menu } from '../menus/entities/menu.entity';
import { StockService } from '../menus/stock.service';
import { CreateAcademicEventDto } from './dto/academic-event.dto';
import { OrderPageDto, OrderRecordDto } from './dto/order-records.dto';

export type Granularity = 'daily' | 'weekly' | 'monthly';

export interface Slice {
  name: string;
  value: number;
}

const LOW_STOCK = 15;

/** Days and hours are those on the cafeteria's clock. */
const local = (column: string) => `(${column} AT TIME ZONE 'Africa/Nairobi')`;
const periodOf = (unit: string, column: string) =>
  `date_trunc('${unit}', ${local(column)}) AT TIME ZONE 'Africa/Nairobi'`;
const TODAY = periodOf('day', 'now()');

/** Every change in revenue. Top-ups are not income until they are spent. */
const REVENUE = `(
  SELECT CASE kind WHEN 'REFUND' THEN -amount ELSE amount END AS amount,
         created_at
  FROM payments
  WHERE (kind IN ('ORDER', 'REFUND') AND status = 'COMPLETED')
     -- Refunds were saved this way before the wallet had a ledger.
     OR (kind = 'REFUND' AND status = 'REFUNDED')
)`;

/** Items of paid orders that were not refunded. */
const SOLD = `(
  SELECT item.dish_id, item.quantity, item.unit_price, o.created_at
  FROM order_items item JOIN orders o ON o.id = item.order_id
  WHERE item.status <> 'REFUNDED' AND o.status IN
    ('CONFIRMED', 'PARTIALLY_COLLECTED', 'COLLECTED', 'PARTIALLY_REFUNDED')
)`;

/**
 * Totals of each table are added up before tables are joined. Joining first
 * repeats a row for every match, which counts it more than once.
 */
@Injectable()
export class AnalyticsService {
  constructor(
    private readonly db: DataSource,
    private readonly stock: StockService,
  ) {}

  async getRevenue() {
    const [[{ total }], salesByDish] = await Promise.all([
      this.db.query<[{ total: number }]>(
        `SELECT COALESCE(SUM(amount), 0)::float AS total FROM ${REVENUE} r`,
      ),
      this.db.query<Array<{ dishName: string; sales: number }>>(
        `SELECT d.name AS "dishName",
                SUM(s.quantity * s.unit_price)::float AS sales
         FROM ${SOLD} s JOIN dishes d ON d.id = s.dish_id
         GROUP BY d.name ORDER BY sales DESC`,
      ),
    ]);
    return { totalRevenue: total, salesByDish };
  }

  async getOrderStats() {
    const [{ placed, collected }] = await this.db.query<
      [{ placed: number; collected: number }]
    >(
      `SELECT COUNT(*)::int AS placed,
              COUNT(*) FILTER (WHERE status = 'COLLECTED')::int AS collected
       FROM orders`,
    );
    const rate = placed > 0 ? (collected / placed) * 100 : 0;
    return {
      totalPlaced: placed,
      totalCollected: collected,
      collectionRate: Number(rate.toFixed(2)),
    };
  }

  /** Dishes on the active menu that are sold out or close to it. */
  async getLowStock() {
    const menu = await this.db.manager.findOne(Menu, {
      where: { isActive: true },
      relations: { dishes: true },
    });
    const alerts = await Promise.all(
      (menu?.dishes ?? []).map(async (dish) => {
        const remainingQuantity = await this.stock.remaining(dish);
        return {
          dishId: dish.id,
          name: dish.name,
          preparedQuantity: dish.preparedQuantity,
          remainingQuantity,
          lowStockAt: dish.lowStockAt,
          soldOutAt: dish.soldOutAt,
          isSoldOut: remainingQuantity <= 0,
        };
      }),
    );
    const since = (alert: (typeof alerts)[number]) =>
      (alert.soldOutAt ?? alert.lowStockAt)?.getTime() ?? 0;
    return alerts
      .filter((alert) => alert.remainingQuantity <= LOW_STOCK)
      .sort((a, b) => since(b) - since(a));
  }

  async getOrderPage(page: number, pageSize: number): Promise<OrderPageDto> {
    const [records, [{ total }]] = await Promise.all([
      this.getOrderRecords({ limit: pageSize, offset: (page - 1) * pageSize }),
      this.db.query<[{ total: number }]>(
        'SELECT COUNT(*)::int AS total FROM orders',
      ),
    ]);
    return { records, total, page, pageSize };
  }

  /** One row per order, however many payments it took. */
  getOrderRecords({
    start,
    end,
    limit,
    offset = 0,
  }: {
    start?: Date;
    end?: Date;
    /** Every order when left out. */
    limit?: number;
    offset?: number;
  } = {}): Promise<OrderRecordDto[]> {
    return this.db.query<OrderRecordDto[]>(
      `SELECT o.id AS "orderId",
              COALESCE(o.user_id::text, 'Walk-In') AS "userId",
              o.total_amount::float AS "totalAmount",
              o.status,
              o.points_redeemed AS "pointsRedeemed",
              COALESCE(p.methods, 'N/A') AS "paymentMethod",
              COALESCE(p.refs, 'N/A') AS "transactionReference",
              o.created_at AS "createdAt"
       FROM (
         SELECT * FROM orders
         WHERE ($1::timestamptz IS NULL OR created_at >= $1)
           AND ($2::timestamptz IS NULL OR created_at <= $2)
         -- The id settles the order of rows saved at the same moment.
         ORDER BY created_at DESC, id DESC
         LIMIT $3 OFFSET $4
       ) o
       LEFT JOIN LATERAL (
         SELECT string_agg(DISTINCT method, ' + ' ORDER BY method) AS methods,
                string_agg(COALESCE(receipt_number, transaction_reference),
                           ' + ') AS refs
         FROM payments
         WHERE order_id = o.id AND kind = 'ORDER' AND status <> 'FAILED'
       ) p ON true
       ORDER BY o.created_at DESC, o.id DESC`,
      [start ?? null, end ?? null, limit ?? null, offset],
    );
  }

  async getKpiStats() {
    const [stats] = await this.db.query<
      [
        {
          todayRevenue: number;
          todayOrders: number;
          activeUsers24h: number;
          mpesaSuccessRate: number;
        },
      ]
    >(
      `SELECT
         (SELECT COALESCE(SUM(amount), 0)::float FROM ${REVENUE} r
          WHERE created_at >= ${TODAY}) AS "todayRevenue",
         (SELECT COUNT(*)::int FROM orders
          WHERE created_at >= ${TODAY}) AS "todayOrders",
         (SELECT COUNT(DISTINCT user_id)::int FROM orders
          WHERE created_at >= now() - INTERVAL '24 hours') AS "activeUsers24h",
         (SELECT COALESCE(ROUND(AVG(
                   CASE status WHEN 'COMPLETED' THEN 100 ELSE 0 END), 2), 0)::float
          FROM payments
          WHERE method = 'MPESA' AND status <> 'PENDING'
            AND created_at >= ${TODAY}) AS "mpesaSuccessRate"`,
    );
    return stats;
  }

  async getOrderOverview(start: Date, end: Date, granularity: Granularity) {
    const unit = { daily: 'day', weekly: 'week', monthly: 'month' }[
      granularity
    ];
    return this.db.query<
      Array<{ period: Date; orderCount: number; revenue: number }>
    >(
      `SELECT period,
              COALESCE(o.count, 0) AS "orderCount",
              COALESCE(r.total, 0) AS revenue
       FROM (
         SELECT ${periodOf(unit ?? 'day', 'created_at')} AS period,
                COUNT(*)::int AS count
         FROM orders WHERE created_at BETWEEN $1 AND $2 GROUP BY 1
       ) o
       FULL JOIN (
         SELECT ${periodOf(unit ?? 'day', 'created_at')} AS period,
                SUM(amount)::float AS total
         FROM ${REVENUE} r WHERE created_at BETWEEN $1 AND $2 GROUP BY 1
       ) r USING (period)
       ORDER BY period`,
      [start, end],
    );
  }

  /** Orders by hour and by day of the week, where 0 is Sunday. */
  getHourlyDistribution(start: Date, end: Date) {
    return this.db.query<
      Array<{ dayOfWeek: number; hour: number; orderCount: number }>
    >(
      `SELECT EXTRACT(DOW FROM ${local('created_at')})::int AS "dayOfWeek",
              EXTRACT(HOUR FROM ${local('created_at')})::int AS hour,
              COUNT(*)::int AS "orderCount"
       FROM orders
       WHERE created_at BETWEEN $1 AND $2
       GROUP BY 1, 2 ORDER BY 1, 2`,
      [start, end],
    );
  }

  async getMenuPerformance(start: Date, end: Date) {
    const range = [start, end];
    const [topDishes, bottomDishes, categoryShare] = await Promise.all([
      this.db.query<Array<{ name: string; quantitySold: number }>>(
        `SELECT d.name, SUM(s.quantity)::int AS "quantitySold"
         FROM ${SOLD} s JOIN dishes d ON d.id = s.dish_id
         WHERE s.created_at BETWEEN $1 AND $2
         GROUP BY d.name ORDER BY "quantitySold" DESC, d.name LIMIT 5`,
        range,
      ),
      this.db.query<Array<{ name: string; quantitySold: number }>>(
        `SELECT d.name, COALESCE(SUM(s.quantity), 0)::int AS "quantitySold"
         FROM dishes d
         LEFT JOIN ${SOLD} s
           ON s.dish_id = d.id AND s.created_at BETWEEN $1 AND $2
         GROUP BY d.name ORDER BY "quantitySold", d.name LIMIT 5`,
        range,
      ),
      this.db.query<Slice[]>(
        `SELECT COALESCE(d.category, 'Meals') AS name,
                SUM(s.quantity * s.unit_price)::float AS value
         FROM ${SOLD} s JOIN dishes d ON d.id = s.dish_id
         WHERE s.created_at BETWEEN $1 AND $2
         GROUP BY 1`,
        range,
      ),
    ]);
    return { topDishes, bottomDishes, categoryShare };
  }

  async getPaymentHealth(start: Date, end: Date) {
    const range = [start, end];
    const [mpesaSplit, failureReasons, [{ seconds }]] = await Promise.all([
      this.db.query<Slice[]>(
        `SELECT status AS name, COUNT(*)::int AS value FROM payments
         WHERE method = 'MPESA' AND created_at BETWEEN $1 AND $2
         GROUP BY status`,
        range,
      ),
      this.db.query<Slice[]>(
        `SELECT COALESCE(failure_reason, 'Not recorded') AS name,
                COUNT(*)::int AS value
         FROM payments
         WHERE method = 'MPESA' AND status = 'FAILED'
           AND created_at BETWEEN $1 AND $2
         GROUP BY 1 ORDER BY value DESC`,
        range,
      ),
      this.db.query<[{ seconds: number }]>(
        `SELECT COALESCE(ROUND(AVG(
                  EXTRACT(EPOCH FROM p.updated_at - o.created_at))), 0)::int
                  AS seconds
         FROM payments p JOIN orders o ON o.id = p.order_id
         WHERE p.kind = 'ORDER' AND p.status = 'COMPLETED'
           AND p.created_at BETWEEN $1 AND $2`,
        range,
      ),
    ]);
    return { mpesaSplit, failureReasons, avgConfirmationTimeSeconds: seconds };
  }

  async getFulfillmentStats(start: Date, end: Date) {
    const range = [start, end];
    const [pickupRate, waitTimeTrend] = await Promise.all([
      // Uncollected orders are refunded at the end of the day.
      this.db.query<Slice[]>(
        `SELECT CASE status
                  WHEN 'CONFIRMED' THEN 'Pending Pickup'
                  WHEN 'REFUNDED' THEN 'No-Show'
                  ELSE 'Picked Up'
                END AS name,
                COUNT(*)::int AS value
         FROM orders
         WHERE status IN ('CONFIRMED', 'REFUNDED', 'PARTIALLY_COLLECTED',
                          'COLLECTED', 'PARTIALLY_REFUNDED')
           AND created_at BETWEEN $1 AND $2
         GROUP BY 1`,
        range,
      ),
      this.db.query<Array<{ date: string; avgWaitTime: number }>>(
        `SELECT ${local('created_at')}::date::text AS date,
                ROUND(AVG(EXTRACT(EPOCH FROM updated_at - created_at)) / 60)::int
                  AS "avgWaitTime"
         FROM orders
         WHERE status = 'COLLECTED' AND created_at BETWEEN $1 AND $2
         GROUP BY 1 ORDER BY 1`,
        range,
      ),
    ]);
    return { pickupRate, waitTimeTrend };
  }

  async getUserBehavior(start: Date, end: Date) {
    const range = [start, end];
    const [[users], [stages]] = await Promise.all([
      this.db.query<[{ new: number; returning: number }]>(
        `SELECT COUNT(*) FILTER (WHERE first >= $1)::int AS new,
                COUNT(*) FILTER (WHERE first < $1)::int AS returning
         FROM (
           SELECT MIN(created_at) AS first, MAX(created_at) AS last
           FROM orders
           WHERE user_id IS NOT NULL AND created_at <= $2
           GROUP BY user_id
         ) customers
         WHERE last >= $1`,
        range,
      ),
      this.db.query<
        [{ placed: number; started: number; paid: number; collected: number }]
      >(
        `SELECT COUNT(*)::int AS placed,
                COUNT(*) FILTER (WHERE EXISTS (
                  SELECT 1 FROM payments p
                  WHERE p.order_id = o.id AND p.kind = 'ORDER'
                ))::int AS started,
                COUNT(*) FILTER (WHERE status IN
                  ('CONFIRMED', 'PARTIALLY_COLLECTED', 'COLLECTED',
                   'REFUNDED', 'PARTIALLY_REFUNDED'))::int AS paid,
                COUNT(*) FILTER (WHERE status IN
                  ('PARTIALLY_COLLECTED', 'COLLECTED',
                   'PARTIALLY_REFUNDED'))::int AS collected
         FROM orders o
         WHERE created_at BETWEEN $1 AND $2`,
        range,
      ),
    ]);
    return {
      userSplit: [
        { name: 'New Users', value: users.new },
        { name: 'Returning Users', value: users.returning },
      ],
      funnel: [
        { stage: 'Orders placed', value: stages.placed },
        { stage: 'Payment started', value: stages.started },
        { stage: 'Paid', value: stages.paid },
        { stage: 'Collected', value: stages.collected },
      ],
    };
  }

  /** Portions prepared and sold on each menu day. */
  getInventoryStats(start: Date, end: Date) {
    return this.db.query<
      Array<{ date: string; prepared: number; sold: number }>
    >(
      `SELECT m.publish_date::text AS date,
              SUM(d.prepared_quantity)::int AS prepared,
              COALESCE(SUM(s.quantity), 0)::int AS sold
       FROM menus m
       JOIN dishes d ON d.menu_id = m.id
       LEFT JOIN (
         SELECT dish_id, SUM(quantity) AS quantity
         FROM ${SOLD} sold GROUP BY dish_id
       ) s ON s.dish_id = d.id
       WHERE m.publish_date BETWEEN ${local('$1::timestamptz')}::date
                                AND ${local('$2::timestamptz')}::date
       GROUP BY m.publish_date ORDER BY m.publish_date`,
      [start, end],
    );
  }

  getAcademicEvents() {
    return this.db.query<Array<CreateAcademicEventDto & { id: string }>>(
      `SELECT id, name, event_type AS "eventType",
              start_date::text AS "startDate", end_date::text AS "endDate"
       FROM academic_events ORDER BY start_date`,
    );
  }

  async createAcademicEvent(dto: CreateAcademicEventDto) {
    const [{ id }] = await this.db.query<[{ id: string }]>(
      `INSERT INTO academic_events (name, event_type, start_date, end_date)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [dto.name, dto.eventType, dto.startDate, dto.endDate],
    );
    return { id, ...dto };
  }

  async deleteAcademicEvent(id: string): Promise<void> {
    await this.db.query('DELETE FROM academic_events WHERE id = $1', [id]);
  }
}
