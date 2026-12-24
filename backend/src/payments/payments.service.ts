import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, Repository } from 'typeorm';
import { Payment } from './entities/payment.entity';
import { Wallet } from './entities/wallet.entity';
import { Order } from '../orders/entities/order.entity';
import { ReferenceNumber } from '../orders/entities/reference-number.entity';
import { PublicUser, UsersService } from '../users/users.service';
import { lockOrder } from '../orders/order-lock';
import { canReadOrder } from '../orders/order-access';
import { ReferenceService } from '../orders/reference.service';
import { callbackKeyOf, paymentIdOf } from './callback-key';
import {
  PaymentProvider,
  PaymentRefusedError,
} from './providers/payment-provider';
import { SettlementService } from './settlement.service';
import { WalletService } from './wallet.service';

export interface MpesaCallbackPayload {
  Body?: {
    stkCallback?: {
      CheckoutRequestID?: unknown;
      CallbackMetadata?: { Item?: Array<{ Name?: string; Value?: unknown }> };
    };
  };
}

export interface PaymentStatus {
  status: string;
  /** Null for a top-up. */
  orderStatus: string | null;
  transactionReference: string | null;
  referenceCode: string | null;
}

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    @InjectRepository(Payment)
    private readonly paymentRepository: Repository<Payment>,
    @InjectRepository(Order)
    private readonly orderRepository: Repository<Order>,
    private readonly usersService: UsersService,
    private readonly referenceService: ReferenceService,
    private readonly provider: PaymentProvider,
    private readonly settlement: SettlementService,
    private readonly wallet: WalletService,
    private readonly dataSource: DataSource,
    private readonly config: ConfigService,
  ) {}

  private formatPhoneNumber(phone: string): string {
    const cleaned = phone.replace(/\D/g, '');
    if (cleaned.startsWith('0')) {
      return '254' + cleaned.substring(1);
    }
    if (cleaned.startsWith('254') && cleaned.length === 12) {
      return cleaned;
    }
    if (cleaned.length === 9) {
      return '254' + cleaned;
    }
    throw new BadRequestException(
      'Invalid Kenyan phone number. Use 07XXXXXXXX or 2547XXXXXXXX.',
    );
  }

  async getWalletBalance(userId: string): Promise<number> {
    const wallet = await this.dataSource.manager.findOneBy(Wallet, { userId });
    return Number(wallet?.balance ?? 0);
  }

  async triggerWalletTopUp(userId: string, amount: number) {
    const phone = await this.phoneOf(userId);
    const payment = await this.paymentRepository.save({
      userId,
      amount,
      kind: 'TOPUP',
      method: 'MPESA',
      status: 'PENDING',
    });
    await this.requestMoney(payment, phone);
    return toPaymentView(payment);
  }

  /** Sends an M-Pesa prompt for the whole order. */
  async triggerStkPush(orderId: string, userId: string) {
    const { payment } = await this.payOrder(userId, orderId, 'MPESA', false);
    return toPaymentView(payment!);
  }

  async processPayment(
    userId: string,
    orderId: string,
    method: 'MPESA' | 'WALLET',
    useWallet: boolean,
  ): Promise<{
    status: 'SUCCESS' | 'PENDING';
    remainder?: number;
    referenceCode?: string;
  }> {
    const { payment, referenceCode } = await this.payOrder(
      userId,
      orderId,
      method,
      useWallet,
    );
    return payment
      ? { status: 'PENDING', remainder: Number(payment.amount) }
      : { status: 'SUCCESS', referenceCode };
  }

  /**
   * Takes what the wallet covers and asks M-Pesa for the rest. M-Pesa is only
   * called after the commit, so no lock is held while waiting for it.
   */
  private async payOrder(
    userId: string,
    orderId: string,
    method: 'MPESA' | 'WALLET',
    useWallet: boolean,
  ): Promise<{ payment?: Payment; referenceCode?: string }> {
    const phone = method === 'MPESA' ? await this.phoneOf(userId) : null;

    const { payment, confirmed } = await this.dataSource.transaction(
      async (manager) => {
        const order = await lockOrder(manager, orderId);
        if (!order || order.userId !== userId) {
          throw new NotFoundException(`Order with ID ${orderId} not found`);
        }
        if (order.status === 'EXPIRED') {
          throw new BadRequestException(
            'Your order expired before it was paid. Please order again.',
          );
        }
        if (order.status !== 'PENDING') {
          throw new BadRequestException(
            `Order has already been processed with status: ${order.status}`,
          );
        }
        if (
          await manager.existsBy(Payment, {
            orderId,
            kind: 'ORDER',
            status: 'PENDING',
          })
        ) {
          throw new ConflictException(
            'A payment for this order is already in progress',
          );
        }

        const total = Number(order.totalAmount);
        const balance = useWallet
          ? await this.wallet.lockBalance(manager, userId)
          : 0;
        // M-Pesa only takes whole shillings, so cents stay in the wallet.
        const fromWallet = balance >= total ? total : Math.floor(balance);
        const rest = total - fromWallet;
        if (rest > 0 && !phone) {
          throw new BadRequestException(
            'The wallet does not cover this order. Pay the rest with M-Pesa.',
          );
        }

        const base = { orderId, userId, kind: 'ORDER' };
        if (fromWallet > 0) {
          const part = await manager.save(Payment, {
            ...base,
            amount: fromWallet,
            method: 'WALLET',
            status: 'COMPLETED',
          });
          await this.wallet.debit(
            manager,
            userId,
            fromWallet,
            `payment:${(part as Payment).id}`,
          );
        }
        if (rest > 0) {
          return {
            payment: await manager.save(
              Payment,
              manager.create(Payment, {
                ...base,
                amount: rest,
                method: 'MPESA',
                status: 'PENDING',
              }),
            ),
          };
        }
        return {
          confirmed: await this.settlement.confirmOrder(manager, order),
        };
      },
    );

    if (payment) {
      await this.requestMoney(payment, phone!);
      return { payment };
    }
    await confirmed.afterCommit();
    return { referenceCode: confirmed.referenceCode };
  }

  /**
   * A refused payment fails at once, which gives everything back. Without a
   * clear answer it stays pending: the callback says what became of it.
   */
  private async requestMoney(payment: Payment, phone: string): Promise<void> {
    try {
      const { checkoutRequestId } = await this.provider.initiate({
        phone,
        amount: Number(payment.amount),
        reference: payment.orderId ?? 'TOPUP',
        callbackKey: callbackKeyOf(payment.id, this.callbackSecret()),
      });
      await this.paymentRepository.update(payment.id, { checkoutRequestId });
    } catch (error) {
      if (!(error instanceof PaymentRefusedError)) {
        this.logger.warn(
          `No clear answer for payment ${payment.id}: ${(error as Error).message}`,
        );
        return;
      }
      await this.settlement.settle(payment.id, {
        state: 'FAILED',
        reason: 'The payment could not be started',
      });
      throw error;
    }
  }

  private callbackSecret(): string {
    return this.config.getOrThrow<string>('jwt.secret');
  }

  private async phoneOf(userId: string): Promise<string> {
    const user = await this.usersService.findById(userId);
    if (!user?.phoneNumber) {
      throw new BadRequestException(
        'User does not have a registered phone number for M-Pesa push',
      );
    }
    return this.formatPhoneNumber(user.phoneNumber);
  }

  /**
   * Anyone can post here, so a callback only says which payment to look at.
   * What happened to it is asked from the provider.
   */
  async handleCallback(
    payload: MpesaCallbackPayload,
    key?: string,
  ): Promise<void> {
    const callback = payload?.Body?.stkCallback;
    const checkoutRequestId = callback?.CheckoutRequestID;
    if (typeof checkoutRequestId !== 'string' || !checkoutRequestId) {
      this.logger.warn('Ignored a malformed M-Pesa callback');
      return;
    }
    const payment =
      (await this.paymentRepository.findOneBy({ checkoutRequestId })) ??
      (await this.adoptCheckout(checkoutRequestId, key));
    if (!payment) {
      // Kept in the log so money we lost track of can be traced by hand.
      const id = JSON.stringify(checkoutRequestId.slice(0, 100));
      this.logger.warn(`Ignored a callback for unknown payment ${id}`);
      return;
    }

    const items = callback?.CallbackMetadata?.Item;
    const value = Array.isArray(items)
      ? items.find((item) => item?.Name === 'MpesaReceiptNumber')?.Value
      : undefined;
    const receipt =
      typeof value === 'string' && /^[A-Z0-9]{8,12}$/.test(value)
        ? value
        : undefined;
    await this.settlement.confirm(payment.id, receipt);
    if (
      receipt &&
      key &&
      paymentIdOf(key, this.callbackSecret()) === payment.id
    ) {
      await this.keepLateReceipt(payment.id, receipt);
    }
  }

  /**
   * The regular check may have settled the payment before its callback came.
   * Only a callback to the payment's own secret address gets here, because the
   * provider is not asked again. No money depends on the receipt.
   */
  private async keepLateReceipt(id: string, receipt: string): Promise<void> {
    await this.paymentRepository.query(
      `UPDATE payments SET receipt_number = $2
       WHERE id = $1 AND method = 'MPESA' AND status = 'COMPLETED'
         AND receipt_number IS NULL`,
      [id, receipt],
    );
  }

  /** Finds the payment whose checkout id never reached us. */
  private async adoptCheckout(
    checkoutRequestId: string,
    key?: string,
  ): Promise<Payment | null> {
    const id = key ? paymentIdOf(key, this.callbackSecret()) : null;
    if (!id) return null;
    const { affected } = await this.paymentRepository.update(
      { id, status: 'PENDING', checkoutRequestId: IsNull() },
      { checkoutRequestId },
    );
    return affected ? this.paymentRepository.findOneBy({ id }) : null;
  }

  async getPaymentStatus(
    orderId: string,
    user: PublicUser,
  ): Promise<PaymentStatus> {
    // The wallet part of a split payment is complete before M-Pesa has paid,
    // so the M-Pesa part decides.
    const payments = await this.paymentRepository.findBy({
      orderId,
      kind: 'ORDER',
    });
    const payment =
      payments.find(({ method }) => method === 'MPESA') ?? payments[0];
    if (!payment || !(await this.canReadPaymentsOf(orderId, user))) {
      throw new NotFoundException(
        `No payment logs found for order ID: ${orderId}`,
      );
    }
    return this.currentStatus(payment);
  }

  async getPaymentStatusByPaymentId(
    paymentId: string,
    user: PublicUser,
  ): Promise<PaymentStatus> {
    const payment = await this.paymentRepository.findOneBy({ id: paymentId });
    const readable =
      payment !== null &&
      (payment.userId === user.id ||
        user.role === 'Admin' ||
        (payment.orderId !== null &&
          (await this.canReadPaymentsOf(payment.orderId, user))));
    if (!readable) {
      throw new NotFoundException(
        `No payment log found for payment ID: ${paymentId}`,
      );
    }
    return this.currentStatus(payment);
  }

  /** Polling settles the payment too, so a lost callback costs nothing. */
  private async currentStatus(payment: Payment): Promise<PaymentStatus> {
    let current = payment;
    if (payment.status === 'PENDING') {
      await this.settlement.confirm(payment.id);
      current = await this.paymentRepository.findOneByOrFail({
        id: payment.id,
      });
    }
    const reference = current.orderId
      ? await this.referenceService.getReferenceByOrderId(current.orderId)
      : null;
    const order = current.orderId
      ? await this.orderRepository.findOneBy({ id: current.orderId })
      : null;
    return {
      status: current.status,
      orderStatus: order?.status ?? null,
      transactionReference: publicReference(current),
      referenceCode: reference?.referenceCode ?? null,
    };
  }

  private async canReadPaymentsOf(
    orderId: string,
    user: PublicUser,
  ): Promise<boolean> {
    const order = await this.orderRepository.findOneBy({ id: orderId });
    return order !== null && canReadOrder(order, user);
  }

  async getTransactionHistory(userId: string): Promise<object[]> {
    const payments = await this.paymentRepository.find({
      where: { userId },
      order: { createdAt: 'DESC' },
    });

    const history = [];
    for (const payment of payments) {
      let orderCode: string | null = null;
      if (payment.orderId) {
        const refNum = await this.dataSource
          .getRepository(ReferenceNumber)
          .findOne({ where: { orderId: payment.orderId } });
        if (refNum) {
          orderCode = refNum.referenceCode;
        }
      }
      history.push({
        ...toPaymentView(payment),
        orderCode,
      });
    }
    return history;
  }
}

/** The M-Pesa receipt if there is one, otherwise a reference of our own. */
function publicReference(payment: Payment): string {
  return (
    payment.receiptNumber ??
    payment.transactionReference ??
    `CQ-${payment.id.slice(0, 8).toUpperCase()}`
  );
}

/** What clients may see. The checkout id is not part of it. */
function toPaymentView(payment: Payment) {
  return {
    id: payment.id,
    orderId: payment.orderId ?? null,
    kind: payment.kind,
    amount: Number(payment.amount),
    method: payment.method,
    status: payment.status,
    transactionReference: publicReference(payment),
    createdAt: payment.createdAt,
  };
}
