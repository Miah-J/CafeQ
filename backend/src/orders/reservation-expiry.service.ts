import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { DataSource } from 'typeorm';
import { captureError } from '../observability/error-tracking';
import { SettlementService } from '../payments/settlement.service';

/** How long an unpaid order holds its portions. */
const UNPAID_MINUTES = 10;
/** An M-Pesa prompt that is still open gets longer, but not for ever. */
const PAYING_MINUTES = 30;

@Injectable()
export class ReservationExpiryService {
  private readonly logger = new Logger(ReservationExpiryService.name);
  private running = false;

  constructor(
    private readonly dataSource: DataSource,
    private readonly settlement: SettlementService,
  ) {}

  @Interval('expire-unpaid-orders', 60_000)
  async run(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const expired = await this.expireStale();
      if (expired > 0) this.logger.log(`Expired ${expired} unpaid orders`);
    } catch (error) {
      captureError(error, { job: 'expire-orders' });
      this.logger.error(`Could not expire orders: ${(error as Error).message}`);
    } finally {
      this.running = false;
    }
  }

  /** Returns the number of orders that expired. */
  async expireStale(now = new Date()): Promise<number> {
    const before = (minutes: number) =>
      new Date(now.getTime() - minutes * 60_000);
    const orders = await this.dataSource.query<
      Array<{ id: string; created_at: Date; payment_id: string | null }>
    >(
      `SELECT o.id, o.created_at, p.id AS payment_id
       FROM orders o
       LEFT JOIN payments p
         ON p.order_id = o.id AND p.kind = 'ORDER' AND p.status = 'PENDING'
       WHERE o.status = 'PENDING' AND o.created_at < $1
       ORDER BY o.created_at`,
      [before(UNPAID_MINUTES)],
    );

    let expired = 0;
    for (const order of orders) {
      try {
        // The money may have arrived without anyone noticing.
        if (order.payment_id) await this.settlement.confirm(order.payment_id);
        const evenIfPaying = order.created_at < before(PAYING_MINUTES);
        if (await this.settlement.expireOrder(order.id, evenIfPaying)) {
          expired++;
        }
      } catch (error) {
        captureError(error, { job: 'expire-orders' });
        this.logger.error(
          `Could not expire order ${order.id}: ${(error as Error).message}`,
        );
      }
    }
    return expired;
  }
}
