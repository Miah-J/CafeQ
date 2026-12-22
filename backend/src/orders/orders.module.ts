import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OrdersService } from './orders.service';
import { OrdersController } from './orders.controller';
import { Order } from './entities/order.entity';
import { OrderItem } from './entities/order-item.entity';
import { ReferenceNumber } from './entities/reference-number.entity';
import { ReservationExpiryService } from './reservation-expiry.service';
import { ReferenceService } from './reference.service';
import { Payment } from '../payments/entities/payment.entity';
import { Dish } from '../menus/entities/dish.entity';
import { AuthModule } from '../auth/auth.module';
import { MenusModule } from '../menus/menus.module';
import { UsersModule } from '../users/users.module';
import { PaymentsModule } from '../payments/payments.module';
import { KitchenModule } from '../kitchen/kitchen.module';
import { LoyaltyModule } from '../loyalty/loyalty.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Order,
      OrderItem,
      ReferenceNumber,
      Payment,
      Dish,
    ]),
    AuthModule,
    MenusModule,
    UsersModule,
    KitchenModule,
    LoyaltyModule,
    forwardRef(() => PaymentsModule),
  ],
  controllers: [OrdersController],
  providers: [OrdersService, ReferenceService, ReservationExpiryService],
  exports: [OrdersService, ReferenceService, TypeOrmModule],
})
export class OrdersModule {}
