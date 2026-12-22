import { Module, forwardRef } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Payment } from './entities/payment.entity';
import { Wallet } from './entities/wallet.entity';
import { Order } from '../orders/entities/order.entity';
import { PaymentsService } from './payments.service';
import { SettlementService } from './settlement.service';
import { WalletService } from './wallet.service';
import { PaymentsController } from './payments.controller';
import { DarajaProvider } from './providers/daraja.provider';
import { PaymentProvider } from './providers/payment-provider';
import { SimulatedProvider } from './providers/simulated.provider';
import { UsersModule } from '../users/users.module';
import { MenusModule } from '../menus/menus.module';
import { OrdersModule } from '../orders/orders.module';
import { KitchenModule } from '../kitchen/kitchen.module';
import { LoyaltyModule } from '../loyalty/loyalty.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([Payment, Order, Wallet]),
    UsersModule,
    MenusModule,
    KitchenModule,
    LoyaltyModule,
    forwardRef(() => OrdersModule),
  ],
  controllers: [PaymentsController],
  providers: [
    PaymentsService,
    SettlementService,
    WalletService,
    {
      provide: PaymentProvider,
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        config.get('mpesa.mode') === 'simulate'
          ? new SimulatedProvider()
          : new DarajaProvider(config),
    },
  ],
  exports: [PaymentsService, SettlementService, WalletService],
})
export class PaymentsModule {}
