import {
  Injectable,
  BadRequestException,
  NotFoundException,
  Inject,
  forwardRef,
  HttpException,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import { Order } from './entities/order.entity';
import { OrderItem } from './entities/order-item.entity';
import {
  CreateCashierOrderDto,
  CreateOrderDto,
  CreateOrderItemDto,
} from './dto/orders.dto';
import { MenusService } from '../menus/menus.service';
import { Dish } from '../menus/entities/dish.entity';
import { InsufficientPortionsError } from '../menus/stock.service';
import { Payment } from '../payments/entities/payment.entity';
import { PublicUser, UsersService } from '../users/users.service';
import { canReadOrder } from './order-access';
import { PaymentsService } from '../payments/payments.service';
import { SettlementService } from '../payments/settlement.service';
import { LoyaltyService } from '../loyalty/loyalty.service';
import { checkUnpaidPortions, lockCustomer } from './unpaid-limit';

type NewItem = Pick<OrderItem, 'dishId' | 'quantity' | 'unitPrice'>;

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    @InjectRepository(Order)
    private readonly orderRepository: Repository<Order>,
    @InjectRepository(Dish)
    private readonly dishRepository: Repository<Dish>,
    private readonly dataSource: DataSource,
    private readonly menusService: MenusService,
    private readonly usersService: UsersService,
    @Inject(forwardRef(() => PaymentsService))
    private readonly paymentsService: PaymentsService,
    @Inject(forwardRef(() => SettlementService))
    private readonly settlement: SettlementService,
    private readonly loyaltyService: LoyaltyService,
  ) {}

  async createOrder(userId: string, dto: CreateOrderDto): Promise<Order> {
    const points = dto.pointsToRedeem ?? 0;
    const portions = (dto.items ?? []).reduce(
      (sum, item) => sum + item.quantity,
      0,
    );
    // Refused here already, so that no portions are taken off the menu.
    await checkUnpaidPortions(this.dataSource, userId, portions);
    return this.withPortions(dto.items, (items, total) =>
      this.dataSource.transaction(async (manager) => {
        // Locked first, so orders sent at once are counted one by one.
        await lockCustomer(manager, userId);
        await checkUnpaidPortions(manager, userId, portions);
        if (points > 0) {
          await this.loyaltyService.checkRedemptionEligibility(
            userId,
            points,
            total,
            manager,
          );
        }
        const order = await this.saveOrder(manager, items, {
          userId,
          totalAmount: total - points,
          pointsRedeemed: points,
        });
        await this.loyaltyService.redeemPoints(
          userId,
          points,
          order.id,
          manager,
        );
        return order;
      }),
    );
  }

  async createCashierOrder(
    dto: CreateCashierOrderDto,
    cashierId: string,
  ): Promise<{
    order: Order;
    referenceCode?: string;
    paymentStatus: 'SUCCESS' | 'PENDING';
  }> {
    if (dto.paymentMethod === 'MPESA' && !dto.studentNumber) {
      throw new BadRequestException(
        'Student number is required for M-Pesa payments so we can send the STK push to their phone.',
      );
    }
    const userId = await this.studentIdOf(dto.studentNumber);

    const { order, confirmed } = await this.withPortions(
      dto.items,
      (items, total) =>
        this.dataSource.transaction(async (manager) => {
          const order = await this.saveOrder(manager, items, {
            userId,
            placedBy: cashierId,
            totalAmount: total,
          });
          if (dto.paymentMethod !== 'CASH') return { order, confirmed: null };

          await manager.save(Payment, {
            orderId: order.id,
            userId,
            amount: total,
            kind: 'ORDER',
            method: 'CASH',
            status: 'COMPLETED',
          });
          const confirmed = await this.settlement.confirmOrder(manager, order);
          order.status = 'CONFIRMED';
          return { order, confirmed };
        }),
    );

    if (confirmed) {
      await confirmed.afterCommit();
      return {
        order,
        referenceCode: confirmed.referenceCode,
        paymentStatus: 'SUCCESS',
      };
    }

    // The order is saved by now. If the prompt cannot be sent, the payment
    // service fails the order and releases its portions.
    await this.paymentsService.triggerStkPush(order.id, userId!);
    return { order, paymentStatus: 'PENDING' };
  }

  /**
   * Reserves the portions, then runs the work that saves the order. Nothing is
   * reserved inside a transaction: that takes a second database connection,
   * and ten orders at once would each wait for one the others hold.
   */
  private async withPortions<T>(
    wanted: CreateOrderItemDto[],
    save: (items: NewItem[], total: number) => Promise<T>,
  ): Promise<T> {
    if (!wanted?.length) {
      throw new BadRequestException('Order must contain at least one item');
    }
    const dishes = await this.dishRepository.findBy({
      id: In(wanted.map((item) => item.dishId)),
    });
    const items = wanted.map(({ dishId, quantity }) => {
      const dish = dishes.find(({ id }) => id === dishId);
      if (!dish) {
        throw new NotFoundException(`Dish with ID ${dishId} not found`);
      }
      return { dishId, quantity, unitPrice: Number(dish.price) };
    });

    const reserved: typeof items = [];
    try {
      for (const item of items) {
        await this.menusService.reservePortions(item.dishId, item.quantity);
        reserved.push(item);
      }
      return await save(
        items,
        items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0),
      );
    } catch (error) {
      await this.giveBack(items, reserved, error).catch((failure: Error) =>
        this.logger.error(`Could not give portions back: ${failure.message}`),
      );
      throw error;
    }
  }

  private async giveBack(
    items: NewItem[],
    reserved: NewItem[],
    error: unknown,
  ): Promise<void> {
    if (!(error instanceof HttpException)) {
      // A connection may have broken after Redis took the portions or after
      // the order was saved, so only a new count is sure to be right.
      for (const { dishId } of items) {
        await this.menusService.recountPortions(dishId);
      }
      return;
    }
    for (const { dishId, quantity } of reserved) {
      await this.menusService.releasePortions(dishId, quantity);
    }
    if (error instanceof InsufficientPortionsError) {
      // Redis had portions that the saved orders leave no room for.
      for (const dishId of error.dishIds) {
        await this.menusService.recountPortions(dishId);
      }
    }
  }

  private async saveOrder(
    manager: EntityManager,
    items: NewItem[],
    fields: Partial<Order>,
  ): Promise<Order> {
    await this.menusService.claimPortions(manager, items);
    const order = await manager.save(
      manager.create(Order, { ...fields, status: 'PENDING', items }),
    );
    // Each item points back at the order, which cannot be sent as JSON.
    order.items.forEach((item) => delete (item as Partial<OrderItem>).order);
    return order;
  }

  private async studentIdOf(studentNumber?: string): Promise<string | null> {
    if (!studentNumber) return null;
    const student = await this.usersService.findStudentByNumber(studentNumber);
    if (!student) {
      throw new NotFoundException(
        `Student with number ${studentNumber} not found`,
      );
    }
    return student.id;
  }

  async getOrderForUser(orderId: string, user: PublicUser): Promise<Order> {
    const order = await this.orderRepository.findOne({
      where: { id: orderId },
      relations: { items: true },
    });
    // The same answer for a missing order, so ids cannot be probed.
    if (!order || !canReadOrder(order, user)) {
      throw new NotFoundException(`Order with ID ${orderId} not found`);
    }
    return order;
  }
}
