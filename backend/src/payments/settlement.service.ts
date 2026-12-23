import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { DataSource, EntityManager } from 'typeorm';
import { KitchenService } from '../kitchen/kitchen.service';
import { LoyaltyService } from '../loyalty/loyalty.service';
import { MenusService } from '../menus/menus.service';
import { captureError } from '../observability/error-tracking';
import { OrderItem } from '../orders/entities/order-item.entity';
import { Order } from '../orders/entities/order.entity';
import { lockOrder } from '../orders/order-lock';
import { ReferenceService } from '../orders/reference.service';
import { Payment } from './entities/payment.entity';
import { PaymentProvider, ProviderState } from './providers/payment-provider';
import { WalletService } from './wallet.service';

type FinalState = Exclude<ProviderState, { state: 'PENDING' }>;
type AfterCommit = () => void | Promise<void>;

const BATCH_SIZE = 10;

/**
 * The only place a pending payment is completed or failed. Everything that
 * changes money locks rows in the same order: order, payment, wallet, points.
 */
@Injectable()
export class SettlementService {
  private readonly logger = new Logger(SettlementService.name);
  private running = false;

  constructor(
    private readonly dataSource: DataSource,
    private readonly provider: PaymentProvider,
    private readonly referenceService: ReferenceService,
    private readonly menusService: MenusService,
    private readonly kitchenService: KitchenService,
    private readonly loyaltyService: LoyaltyService,
    private readonly wallet: WalletService,
  ) {}

  /**
   * Asks the provider what happened, then settles once. The receipt comes from
   * the callback, which anyone can post, so it is kept but never trusted.
   */
  async confirm(paymentId: string, receipt?: string): Promise<void> {
    const payment = await this.dataSource.manager.findOneBy(Payment, {
      id: paymentId,
    });
    if (payment?.status !== 'PENDING' || !payment.checkoutRequestId) return;

    let result: ProviderState;
    try {
      result = await this.provider.query(payment.checkoutRequestId);
    } catch (error) {
      this.logger.warn(
        `Could not check payment ${paymentId}: ${(error as Error).message}`,
      );
      return;
    }
    if (result.state !== 'PENDING') {
      await this.settle(paymentId, result, receipt);
    }
  }

  async settle(
    paymentId: string,
    result: FinalState,
    receipt?: string,
  ): Promise<void> {
    const afterCommit = await this.dataSource.transaction(async (manager) => {
      const { orderId } = await manager.findOneByOrFail(Payment, {
        id: paymentId,
      });
      const order = orderId ? await lockOrder(manager, orderId) : null;
      const payment = await manager.findOneOrFail(Payment, {
        where: { id: paymentId },
        lock: { mode: 'pessimistic_write' },
      });
      if (payment.status !== 'PENDING') return null;

      return result.state === 'PAID'
        ? this.complete(manager, payment, order, receipt)
        : this.fail(manager, payment, order, result.reason);
    });
    await afterCommit?.();
  }

  /** Marks a fully paid order as confirmed inside the caller's transaction. */
  async confirmOrder(
    manager: EntityManager,
    order: Order,
  ): Promise<{ referenceCode: string; afterCommit: AfterCommit }> {
    await manager.update(Order, order.id, { status: 'CONFIRMED' });
    const { referenceCode } = await this.referenceService.generateReference(
      order.id,
      manager,
    );
    return {
      referenceCode,
      afterCommit: () => {
        if (order.userId)
          void this.referenceService.sendPaymentConfirmationSms(
            order.id,
            referenceCode,
          );
        for (const { dishId } of order.items) {
          void this.kitchenService.triggerDishUpdate(dishId);
        }
      },
    };
  }

  /** Settles payments whose callback was lost or never sent. */
  @Interval('confirm-pending-payments', 5000)
  async confirmPending(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const due = await this.dataSource.query<
        Array<{ id: string; started: boolean; old: boolean }>
      >(`
        SELECT id, checkout_request_id IS NOT NULL AS started,
               created_at < NOW() - INTERVAL '3 minutes' AS old
        FROM payments
        WHERE status = 'PENDING' AND method = 'MPESA'
          AND CASE
            WHEN checkout_request_id IS NULL
              -- Its callback can still arrive, so it is not given up early.
              THEN created_at < NOW() - INTERVAL '1 day'
            ELSE created_at > NOW() - INTERVAL '3 minutes'
              OR updated_at < NOW() - CASE
                WHEN created_at < NOW() - INTERVAL '1 day'
                  THEN INTERVAL '1 hour'
                ELSE INTERVAL '1 minute'
              END
          END
        ORDER BY created_at DESC
        LIMIT 100`);
      for (let i = 0; i < due.length; i += BATCH_SIZE) {
        await Promise.all(
          due.slice(i, i + BATCH_SIZE).map((payment) => this.check(payment)),
        );
      }
    } catch (error) {
      captureError(error, { job: 'confirm-payments' });
      this.logger.error(
        `Could not check pending payments: ${(error as Error).message}`,
      );
    } finally {
      this.running = false;
    }
  }

  private async check(payment: {
    id: string;
    started: boolean;
    old: boolean;
  }): Promise<void> {
    if (!payment.started) {
      return this.settle(payment.id, {
        state: 'FAILED',
        reason: 'The payment could not be started',
      });
    }
    await this.confirm(payment.id);
    if (payment.old) {
      // Old payments wait a minute between checks, and after a day an hour.
      await this.dataSource.query(
        `UPDATE payments SET updated_at = NOW()
         WHERE id = $1 AND status = 'PENDING'`,
        [payment.id],
      );
    }
  }

  /**
   * Cancels an order nobody paid for. While a prompt is still open the order
   * waits, unless evenIfPaying is set.
   */
  async expireOrder(orderId: string, evenIfPaying: boolean): Promise<boolean> {
    const items = await this.dataSource.transaction(async (manager) => {
      const order = await lockOrder(manager, orderId);
      if (order?.status !== 'PENDING') return null;
      const paying = await manager.existsBy(Payment, {
        orderId,
        kind: 'ORDER',
        status: 'PENDING',
      });
      if (paying && !evenIfPaying) return null;
      await this.cancelOrder(manager, order, 'EXPIRED');
      return order.items;
    });
    if (items) await this.releasePortions(items);
    return items !== null;
  }

  private async complete(
    manager: EntityManager,
    payment: Payment,
    order: Order | null,
    receipt?: string,
  ): Promise<AfterCommit | null> {
    payment.status = 'COMPLETED';
    payment.receiptNumber = receipt ?? null;
    await manager.save(payment);

    if (order?.status === 'PENDING') {
      return (await this.confirmOrder(manager, order)).afterCommit;
    }
    if (order) {
      await this.keepLateMoney(manager, payment);
      return null;
    }
    if (payment.userId) {
      await this.wallet.credit(
        manager,
        payment.userId,
        Number(payment.amount),
        `topup:${payment.id}`,
      );
    }
    return null;
  }

  /** The order is gone, so its money goes to the wallet. */
  private async keepLateMoney(
    manager: EntityManager,
    payment: Payment,
  ): Promise<void> {
    const { userId, orderId } = payment;
    const amount = Number(payment.amount);
    if (!userId) return;
    await this.wallet.credit(manager, userId, amount, `late:${payment.id}`);
    await manager.save(Payment, {
      orderId,
      userId,
      amount,
      kind: 'REFUND',
      method: 'WALLET',
      status: 'COMPLETED',
    });
  }

  private async fail(
    manager: EntityManager,
    payment: Payment,
    order: Order | null,
    reason: string,
  ): Promise<AfterCommit | null> {
    payment.status = 'FAILED';
    payment.failureReason = reason.slice(0, 255);
    await manager.save(payment);
    if (order?.status !== 'PENDING') return null;

    await this.cancelOrder(manager, order, 'FAILED');
    return () => this.releasePortions(order.items);
  }

  /** Gives back wallet money and points held by an order that was not paid. */
  private async cancelOrder(
    manager: EntityManager,
    order: Order,
    status: 'FAILED' | 'EXPIRED',
  ): Promise<void> {
    await manager.update(Order, order.id, { status });
    const walletParts = await manager.findBy(Payment, {
      orderId: order.id,
      kind: 'ORDER',
      method: 'WALLET',
      status: 'COMPLETED',
    });
    for (const part of walletParts) {
      if (part.userId) {
        await this.wallet.credit(
          manager,
          part.userId,
          Number(part.amount),
          `reversal:${part.id}`,
        );
      }
      await manager.update(Payment, part.id, { status: 'REFUNDED' });
    }
    if (order.userId && order.pointsRedeemed > 0) {
      await this.loyaltyService.restorePoints(
        order.userId,
        order.pointsRedeemed,
        order.id,
        manager,
      );
    }
  }

  private async releasePortions(items: OrderItem[]): Promise<void> {
    for (const { dishId, quantity } of items) {
      try {
        await this.menusService.releasePortions(dishId, quantity);
      } catch (error) {
        this.logger.error(
          `Could not release portions: ${(error as Error).message}`,
        );
      }
    }
  }
}
