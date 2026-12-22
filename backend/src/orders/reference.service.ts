import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { ReferenceNumber } from './entities/reference-number.entity';
import { Order } from './entities/order.entity';
import { UsersService } from '../users/users.service';
import { SmsService } from '../auth/sms.service';
import { randomInt } from 'crypto';

const CODE_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

function randomCode(): string {
  return Array.from(
    { length: 6 },
    () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)],
  ).join('');
}

@Injectable()
export class ReferenceService {
  private readonly logger = new Logger(ReferenceService.name);

  constructor(
    @InjectRepository(ReferenceNumber)
    private readonly referenceRepository: Repository<ReferenceNumber>,
    @InjectRepository(Order)
    private readonly orderRepository: Repository<Order>,
    private readonly usersService: UsersService,
    private readonly smsService: SmsService,
  ) {}

  /** Gives the order its collection code; asking again returns the same one. */
  async generateReference(
    orderId: string,
    manager: EntityManager,
  ): Promise<ReferenceNumber> {
    for (let attempt = 0; attempt < 10; attempt++) {
      const existing = await manager.findOneBy(ReferenceNumber, { orderId });
      if (existing) return existing;
      // Skips the insert if the code is taken, then tries another one.
      await manager
        .createQueryBuilder()
        .insert()
        .into(ReferenceNumber)
        .values({ orderId, referenceCode: randomCode() })
        .orIgnore()
        .execute();
    }
    throw new Error(`Could not find a free collection code for ${orderId}`);
  }

  async getReferenceByOrderId(
    orderId: string,
  ): Promise<ReferenceNumber | null> {
    return this.referenceRepository.findOne({ where: { orderId } });
  }

  async sendPaymentConfirmationSms(
    orderId: string,
    referenceCode: string,
  ): Promise<void> {
    try {
      const order = await this.orderRepository.findOne({
        where: { id: orderId },
      });
      if (!order || !order.userId) {
        this.logger.warn(
          `Cannot send SMS: Order ${orderId} not found or has no userId.`,
        );
        return;
      }

      const user = await this.usersService.findById(order.userId);
      if (!user || !user.phoneNumber) {
        this.logger.warn(
          `User ${order.userId} has no phone number. SMS skipped.`,
        );
        return;
      }

      const message = `Dear Student, your payment for CafeQ Order #${referenceCode} is confirmed. Total amount: KES ${Number(order.totalAmount).toFixed(2)}. Thank you!`;

      await this.smsService.sendSms(user.phoneNumber, message);
    } catch {
      // The error can quote the phone number, so it is not logged.
      this.logger.error(`Could not send the SMS for order ${orderId}`);
    }
  }
}
