import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DataSource, EntityManager, In } from 'typeorm';
import { LoyaltyService } from '../loyalty/loyalty.service';
import { MenusService } from '../menus/menus.service';
import { captureError } from '../observability/error-tracking';
import { OrderItem } from '../orders/entities/order-item.entity';
import { Order } from '../orders/entities/order.entity';
import { lockOrder } from '../orders/order-lock';
import { Payment } from '../payments/entities/payment.entity';
import { WalletService } from '../payments/wallet.service';
import { calculateRefund } from './refund-calculator';

/** Unpaid orders are not here: they expire instead. */
const REFUNDABLE = ['CONFIRMED', 'PARTIALLY_COLLECTED'];

export const END_OF_DAY_REFUNDS = 'end-of-day-refunds';

@Injectable()
export class RefundService {
  private readonly logger = new Logger(RefundService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly wallet: WalletService,
    private readonly loyaltyService: LoyaltyService,
    private readonly menusService: MenusService,
  ) {}

  @Cron('59 23 * * *', {
    name: END_OF_DAY_REFUNDS,
    timeZone: 'Africa/Nairobi',
  })
  async handleCronRefunds(): Promise<void> {
    const result = await this.processUncollectedRefunds();
    this.logger.log(
      `End-of-day refunds done for ${result.processedOrdersCount} orders`,
    );
  }

  async processUncollectedRefunds(): Promise<{
    processedOrdersCount: number;
    refundedItemsCount: number;
    totalRefundedAmount: number;
  }> {
    const orders = await this.dataSource.manager.find(Order, {
      select: { id: true },
      where: { status: In(REFUNDABLE) },
    });
    const stats = {
      processedOrdersCount: 0,
      refundedItemsCount: 0,
      totalRefundedAmount: 0,
    };
    for (const { id } of orders) {
      try {
        const refund = await this.refundOrder(id);
        if (!refund) continue;
        stats.processedOrdersCount++;
        stats.refundedItemsCount += refund.items.length;
        stats.totalRefundedAmount += refund.amount;
      } catch (error) {
        captureError(error, { job: 'refund' });
        this.logger.error(
          `Could not refund order ${id}: ${(error as Error).message}`,
        );
      }
    }
    return stats;
  }

  async refundSingleOrder(orderId: string): Promise<{
    refundedItemsCount: number;
    totalRefundedAmount: number;
  }> {
    if (!(await this.dataSource.manager.existsBy(Order, { id: orderId }))) {
      throw new NotFoundException(`Order ${orderId} not found`);
    }
    const refund = await this.refundOrder(orderId);
    if (!refund) {
      throw new BadRequestException(
        'Only paid orders with uncollected items can be refunded',
      );
    }
    return {
      refundedItemsCount: refund.items.length,
      totalRefundedAmount: refund.amount,
    };
  }

  /**
   * Refunds whatever was not collected. Both resulting states are final, so an
   * order is refunded at most once.
   */
  private async refundOrder(
    orderId: string,
  ): Promise<{ amount: number; items: OrderItem[] } | null> {
    const refund = await this.dataSource.transaction(async (manager) => {
      const order = await lockOrder(manager, orderId);
      if (!order || !REFUNDABLE.includes(order.status)) return null;
      const items = order.items.filter((item) => item.status === 'PENDING');
      if (items.length === 0) return null;

      const paid = await sumPayments(manager, orderId, 'ORDER');
      const { amount, points } = calculateRefund({
        paid,
        pointsRedeemed: order.pointsRedeemed,
        alreadyRefunded: await sumPayments(manager, orderId, 'REFUND'),
        items: order.items.map((item) => ({
          listValue: Number(item.unitPrice) * item.quantity,
          refund: item.status === 'PENDING',
        })),
      });

      await manager.update(
        OrderItem,
        items.map((item) => item.id),
        { status: 'REFUNDED' },
      );
      const everything = items.length === order.items.length;
      await manager.update(Order, orderId, {
        status: everything ? 'REFUNDED' : 'PARTIALLY_REFUNDED',
      });
      if (amount > 0) await this.giveBack(manager, order, amount);
      if (order.userId) {
        await this.loyaltyService.restorePoints(
          order.userId,
          points,
          orderId,
          manager,
        );
        if (!everything) {
          // Full collection earns points through a database trigger.
          await this.loyaltyService.creditPointsForCollection(
            order.userId,
            Math.floor((paid - amount) / 10),
            orderId,
            manager,
          );
        }
      }
      return { amount, items };
    });

    for (const { dishId, quantity } of refund?.items ?? []) {
      await this.menusService.releasePortions(dishId, quantity);
    }
    return refund;
  }

  /** Walk-in customers have no wallet, so staff hand the cash back. */
  private async giveBack(
    manager: EntityManager,
    order: Order,
    amount: number,
  ): Promise<void> {
    if (order.userId) {
      await this.wallet.credit(
        manager,
        order.userId,
        amount,
        `refund:${order.id}`,
      );
    }
    await manager.save(Payment, {
      orderId: order.id,
      userId: order.userId,
      amount,
      kind: 'REFUND',
      method: order.userId ? 'WALLET' : 'CASH',
      status: 'COMPLETED',
      transactionReference: order.userId ? null : 'REFUND_AT_COUNTER',
    });
  }
}

async function sumPayments(
  manager: EntityManager,
  orderId: string,
  kind: 'ORDER' | 'REFUND',
): Promise<number> {
  const [{ total }] = await manager.query<Array<{ total: string }>>(
    `SELECT COALESCE(SUM(amount), 0) AS total FROM payments
     WHERE order_id = $1 AND kind = $2
       -- An ORDER payment marked REFUNDED was handed back already.
       AND (status = 'COMPLETED' OR (kind = 'REFUND' AND status = 'REFUNDED'))`,
    [orderId, kind],
  );
  return Number(total);
}
