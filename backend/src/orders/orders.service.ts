import {
  Injectable,
  BadRequestException,
  NotFoundException,
  Inject,
  forwardRef,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import { Order } from './entities/order.entity';
import { OrderItem } from './entities/order-item.entity';
import { CreateOrderDto, CreateCashierOrderDto } from './dto/orders.dto';
import { MenusService } from '../menus/menus.service';
import { Dish } from '../menus/entities/dish.entity';
import { Payment } from '../payments/entities/payment.entity';
import { PublicUser, UsersService } from '../users/users.service';
import { canReadOrder } from './order-access';
import { PaymentsService } from '../payments/payments.service';
import { SettlementService } from '../payments/settlement.service';
import { LoyaltyService } from '../loyalty/loyalty.service';

@Injectable()
export class OrdersService {
  constructor(
    @InjectRepository(Order)
    private readonly orderRepository: Repository<Order>,
    @InjectRepository(OrderItem)
    private readonly orderItemRepository: Repository<OrderItem>,
    @InjectRepository(Dish)
    private readonly dishRepository: Repository<Dish>,
    @InjectRepository(Payment)
    private readonly paymentRepository: Repository<Payment>,
    private readonly dataSource: DataSource,
    private readonly menusService: MenusService,
    private readonly usersService: UsersService,
    @Inject(forwardRef(() => PaymentsService))
    private readonly paymentsService: PaymentsService,
    @Inject(forwardRef(() => SettlementService))
    private readonly settlement: SettlementService,
    private readonly loyaltyService: LoyaltyService,
  ) {}

  async createOrder(
    userId: string | null,
    dto: CreateOrderDto,
  ): Promise<Order> {
    if (!dto.items || dto.items.length === 0) {
      throw new BadRequestException('Order must contain at least one item');
    }

    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    const reservedPortions: Array<{ dishId: string; quantity: number }> = [];

    try {
      let totalAmount = 0;
      const orderItemsToSave: OrderItem[] = [];

      const dbOrder = new Order();
      dbOrder.userId = userId;
      dbOrder.status = 'PENDING';
      dbOrder.totalAmount = 0;

      for (const item of dto.items) {
        const dish = await queryRunner.manager.findOne(Dish, {
          where: { id: item.dishId },
        });
        if (!dish) {
          throw new NotFoundException(`Dish with ID ${item.dishId} not found`);
        }

        try {
          await this.menusService.reservePortions(item.dishId, item.quantity);
          reservedPortions.push({
            dishId: item.dishId,
            quantity: item.quantity,
          });
        } catch (error: any) {
          throw new BadRequestException(
            // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
            error.message ||
              `Insufficient portion availability for dish: ${dish.name}`,
          );
        }

        const unitPrice = Number(dish.price);
        totalAmount += unitPrice * item.quantity;

        const dbItem = new OrderItem();
        dbItem.dishId = item.dishId;
        dbItem.quantity = item.quantity;
        dbItem.unitPrice = unitPrice;
        dbItem.status = 'PENDING';
        dbItem.order = dbOrder;

        orderItemsToSave.push(dbItem);
      }

      dbOrder.totalAmount = totalAmount;
      dbOrder.items = orderItemsToSave;

      let pointsToRedeem = 0;
      if (dto.pointsToRedeem && dto.pointsToRedeem > 0) {
        if (!userId) {
          throw new BadRequestException(
            'Anonymous users cannot redeem loyalty points',
          );
        }
        await this.loyaltyService.checkRedemptionEligibility(
          userId,
          dto.pointsToRedeem,
          totalAmount,
          queryRunner.manager,
        );
        pointsToRedeem = dto.pointsToRedeem;
      }

      dbOrder.pointsRedeemed = pointsToRedeem;
      dbOrder.totalAmount = totalAmount - pointsToRedeem;

      const savedOrder = await queryRunner.manager.save(Order, dbOrder);

      if (pointsToRedeem > 0 && userId) {
        await this.loyaltyService.redeemPoints(
          userId,
          pointsToRedeem,
          savedOrder.id,
          queryRunner.manager,
        );
      }

      await queryRunner.commitTransaction();

      if (savedOrder.items) {
        savedOrder.items.forEach((item) => {
          delete (item as Partial<OrderItem>).order;
        });
      }

      return savedOrder;
    } catch (err) {
      await queryRunner.rollbackTransaction();

      for (const res of reservedPortions) {
        await this.menusService.releasePortions(res.dishId, res.quantity);
      }

      throw err;
    } finally {
      await queryRunner.release();
    }
  }

  async createCashierOrder(
    dto: CreateCashierOrderDto,
    cashierId: string,
  ): Promise<{
    order: Order;
    referenceCode?: string;
    paymentStatus: 'SUCCESS' | 'PENDING';
  }> {
    if (!dto.items || dto.items.length === 0) {
      throw new BadRequestException('Order must contain at least one item');
    }

    // If MPESA is selected, a student number is mandatory (need a phone number)
    if (dto.paymentMethod === 'MPESA' && !dto.studentNumber) {
      throw new BadRequestException(
        'Student number is required for M-Pesa payments so we can send the STK push to their phone.',
      );
    }

    // Resolve student if provided
    let studentUserId: string | null = null;
    if (dto.studentNumber) {
      const student = await this.usersService.findStudentByNumber(
        dto.studentNumber,
      );
      if (!student) {
        throw new NotFoundException(
          `Student with number ${dto.studentNumber} not found`,
        );
      }
      studentUserId = student.id;
    }

    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    const reservedPortions: Array<{ dishId: string; quantity: number }> = [];
    let savedOrder: Order;
    let confirmed: Awaited<
      ReturnType<SettlementService['confirmOrder']>
    > | null = null;

    try {
      let totalAmount = 0;
      const orderItemsToSave: OrderItem[] = [];

      const dbOrder = new Order();
      dbOrder.userId = studentUserId;
      dbOrder.placedBy = cashierId;
      dbOrder.status = 'PENDING';
      dbOrder.totalAmount = 0;

      for (const item of dto.items) {
        const dish = await queryRunner.manager.findOne(Dish, {
          where: { id: item.dishId },
        });
        if (!dish) {
          throw new NotFoundException(`Dish with ID ${item.dishId} not found`);
        }

        try {
          await this.menusService.reservePortions(item.dishId, item.quantity);
          reservedPortions.push({
            dishId: item.dishId,
            quantity: item.quantity,
          });
        } catch (error: any) {
          throw new BadRequestException(
            // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
            error.message ||
              `Insufficient portion availability for dish: ${dish.name}`,
          );
        }

        const unitPrice = Number(dish.price);
        totalAmount += unitPrice * item.quantity;

        const dbItem = new OrderItem();
        dbItem.dishId = item.dishId;
        dbItem.quantity = item.quantity;
        dbItem.unitPrice = unitPrice;
        dbItem.status = 'PENDING';
        dbItem.order = dbOrder;

        orderItemsToSave.push(dbItem);
      }

      dbOrder.totalAmount = totalAmount;
      dbOrder.items = orderItemsToSave;

      savedOrder = await queryRunner.manager.save(Order, dbOrder);

      if (dto.paymentMethod === 'CASH') {
        // Record CASH payment as COMPLETED immediately
        const payment = new Payment();
        payment.orderId = savedOrder.id;
        payment.userId = studentUserId;
        payment.amount = totalAmount;
        payment.method = 'CASH';
        payment.status = 'COMPLETED';
        payment.kind = 'ORDER';
        await queryRunner.manager.save(Payment, payment);
        confirmed = await this.settlement.confirmOrder(
          queryRunner.manager,
          savedOrder,
        );
        savedOrder.status = 'CONFIRMED';
      }

      await queryRunner.commitTransaction();
    } catch (err) {
      await queryRunner.rollbackTransaction();

      for (const res of reservedPortions) {
        await this.menusService.releasePortions(res.dishId, res.quantity);
      }

      throw err;
    } finally {
      await queryRunner.release();
    }

    savedOrder.items.forEach((item) => {
      delete (item as Partial<OrderItem>).order;
    });

    if (confirmed) {
      confirmed.afterCommit();
      return {
        order: savedOrder,
        referenceCode: confirmed.referenceCode,
        paymentStatus: 'SUCCESS',
      };
    }

    // The order is saved by now. If the prompt cannot be sent, the payment
    // service fails the order and releases its portions.
    await this.paymentsService.triggerStkPush(savedOrder.id, studentUserId!);
    return { order: savedOrder, paymentStatus: 'PENDING' };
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
