import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import { Payment } from './entities/payment.entity';
import { Wallet } from './entities/wallet.entity';
import { Order } from '../orders/entities/order.entity';
import { ReferenceNumber } from '../orders/entities/reference-number.entity';
import { PublicUser, UsersService } from '../users/users.service';
import { canReadOrder } from '../orders/order-access';
import { ReferenceService } from '../orders/reference.service';
import { PaymentProvider } from './providers/payment-provider';
import { lockOrder, SettlementService } from './settlement.service';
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
    private readonly configService: ConfigService,
    private readonly usersService: UsersService,
    private readonly referenceService: ReferenceService,
    private readonly provider: PaymentProvider,
    private readonly settlement: SettlementService,
    private readonly wallet: WalletService,
    private readonly dataSource: DataSource,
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

  private isMockMode(): boolean {
    return this.configService.get<string>('mpesa.mode') === 'simulate';
  }

  async getAccessToken(): Promise<string> {
    const consumerKey = this.configService.get<string>('mpesa.consumerKey');
    const consumerSecret = this.configService.get<string>(
      'mpesa.consumerSecret',
    );

    if (!consumerKey || !consumerSecret) {
      throw new BadRequestException(
        'M-Pesa API credentials are not configured',
      );
    }

    const auth = Buffer.from(`${consumerKey}:${consumerSecret}`).toString(
      'base64',
    );

    const res = await this.fetchWithRetry(
      'https://sandbox.safaricom.co.ke/oauth/v1/generate?grant_type=client_credentials',
      {
        headers: {
          Authorization: `Basic ${auth}`,
        },
      },
    );

    if (!res.ok) {
      const errorText = await res.text();
      this.logger.error(`Failed to fetch Daraja Access Token: ${errorText}`);
      throw new BadRequestException(
        'Failed to authenticate with M-Pesa Daraja API',
      );
    }

    const data = (await res.json()) as { access_token: string };
    return data.access_token;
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
    confirmed!.afterCommit();
    return { referenceCode: confirmed!.referenceCode };
  }

  /** A payment that cannot start fails at once, which gives everything back. */
  private async requestMoney(payment: Payment, phone: string): Promise<void> {
    try {
      const { checkoutRequestId } = await this.provider.initiate({
        phone,
        amount: Number(payment.amount),
        reference: payment.orderId ?? 'TOPUP',
      });
      await this.paymentRepository.update(payment.id, { checkoutRequestId });
    } catch (error) {
      await this.settlement.settle(payment.id, {
        state: 'FAILED',
        reason: 'The payment could not be started',
      });
      throw error;
    }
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
  async handleCallback(payload: MpesaCallbackPayload): Promise<void> {
    const callback = payload?.Body?.stkCallback;
    const checkoutRequestId = callback?.CheckoutRequestID;
    if (typeof checkoutRequestId !== 'string' || !checkoutRequestId) {
      this.logger.warn('Ignored a malformed M-Pesa callback');
      return;
    }
    const payment = await this.paymentRepository.findOneBy({
      checkoutRequestId,
    });
    if (!payment) {
      // Kept in the log so money we lost track of can be traced by hand.
      const id = JSON.stringify(checkoutRequestId.slice(0, 100));
      this.logger.warn(`Ignored a callback for unknown payment ${id}`);
      return;
    }

    const items = callback?.CallbackMetadata?.Item;
    const receipt = Array.isArray(items)
      ? items.find((item) => item?.Name === 'MpesaReceiptNumber')?.Value
      : undefined;
    await this.settlement.confirm(
      payment.id,
      typeof receipt === 'string' && /^[A-Z0-9]{8,12}$/.test(receipt)
        ? receipt
        : undefined,
    );
  }

  async getPaymentStatus(
    orderId: string,
    user: PublicUser,
  ): Promise<PaymentStatus> {
    const payment = await this.paymentRepository.findOne({
      where: { orderId, kind: 'ORDER' },
      order: { createdAt: 'DESC' },
    });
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
    return {
      status: current.status,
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

  async triggerB2cRefund(
    userId: string,
    amount: number,
    orderId: string,
  ): Promise<{ success: boolean; transactionId?: string; error?: string }> {
    const user = await this.usersService.findById(userId);
    if (!user || !user.phoneNumber) {
      return {
        success: false,
        error: 'User does not have a registered phone number',
      };
    }

    const formattedPhone = this.formatPhoneNumber(user.phoneNumber);

    if (this.isMockMode()) {
      this.logger.warn(
        `Entering M-Pesa B2C Refund Simulation for order: ${orderId}, amount: ${amount}`,
      );
      const mockB2cReceipt = `B2C_MOCK_${Date.now()}`;
      return { success: true, transactionId: mockB2cReceipt };
    }

    try {
      const token = await this.getAccessToken();
      const b2cShortcode =
        this.configService.get<string>('mpesa.b2cShortcode') || '600192';
      const initiatorName =
        this.configService.get<string>('mpesa.initiatorName') || 'testapi';
      const securityCredential =
        this.configService.get<string>('mpesa.securityCredential') ||
        'mock_credential';
      const callbackUrl =
        this.configService.get<string>('mpesa.b2cCallbackUrl') ||
        this.configService.get<string>('mpesa.callbackUrl');

      const payload = {
        InitiatorName: initiatorName,
        SecurityCredential: securityCredential,
        CommandID: 'BusinessPayment',
        Amount: Math.round(amount),
        PartyA: b2cShortcode,
        PartyB: formattedPhone,
        Remarks: `Refund for uncollected items in order ${orderId.substring(0, 8)}`,
        QueueTimeOutURL: callbackUrl,
        ResultURL: callbackUrl,
        Occasion: 'Refund',
      };

      const res = await this.fetchWithRetry(
        'https://sandbox.safaricom.co.ke/mpesa/b2c/v1/paymentrequest',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(payload),
        },
      );

      if (!res.ok) {
        const errText = await res.text();
        this.logger.error(`Daraja B2C Transfer Request Failed: ${errText}`);
        return { success: false, error: 'Daraja B2C request failed' };
      }

      const data = (await res.json()) as {
        ConversationID?: string;
        OriginatorConversationID?: string;
        ResponseCode?: string;
      };
      if (data.ResponseCode === '0') {
        return { success: true, transactionId: data.ConversationID };
      } else {
        return { success: false, error: 'Daraja B2C rejected request' };
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      this.logger.error(`Failed to execute B2C M-Pesa refund: ${errMsg}`);
      return { success: false, error: errMsg };
    }
  }

  private async fetchWithRetry(
    url: string,
    options: RequestInit,
    retries = 3,
    delay = 2000,
  ): Promise<Response> {
    try {
      const controller = new AbortController();
      const id = setTimeout(() => controller.abort(), 30000); // 30s timeout per attempt

      // Add standard User-Agent to bypass Safaricom WAF / Incapsula challenges
      const headers = new Headers(options.headers);
      if (!headers.has('User-Agent')) {
        headers.set(
          'User-Agent',
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        );
      }

      const res = await fetch(url, {
        ...options,
        headers,
        signal: controller.signal,
      });
      clearTimeout(id);

      if (!res.ok && retries > 0 && res.status >= 500) {
        this.logger.warn(
          `Retrying Daraja API request to ${url}. Attempts remaining: ${retries}`,
        );
        await new Promise((resolve) => setTimeout(resolve, delay));
        return this.fetchWithRetry(url, options, retries - 1, delay * 2);
      }
      return res;
    } catch (err) {
      if (retries > 0) {
        this.logger.warn(
          `Retrying Daraja API request to ${url} due to error: ${err}. Attempts remaining: ${retries}`,
        );
        await new Promise((resolve) => setTimeout(resolve, delay));
        return this.fetchWithRetry(url, options, retries - 1, delay * 2);
      }
      throw err;
    }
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
    amount: Number(payment.amount),
    method: payment.method,
    status: payment.status,
    transactionReference: publicReference(payment),
    createdAt: payment.createdAt,
  };
}
