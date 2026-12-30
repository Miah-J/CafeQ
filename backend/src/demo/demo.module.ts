import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuthModule } from '../auth/auth.module';
import { MenusModule } from '../menus/menus.module';
import { StockModule } from '../menus/stock.module';
import { OrdersModule } from '../orders/orders.module';
import { PaymentsModule } from '../payments/payments.module';
import { RefundModule } from '../refund/refund.module';
import { UsersModule } from '../users/users.module';
import { DemoAccountsService } from './demo-accounts.service';
import { DemoDataService } from './demo-data.service';
import { DemoLimitGuard } from './demo-limit.guard';
import { DemoController } from './demo.controller';

/** Loaded only when DEMO_MODE is true. */
@Module({
  imports: [
    AuthModule,
    MenusModule,
    OrdersModule,
    PaymentsModule,
    RefundModule,
    StockModule,
    UsersModule,
  ],
  controllers: [DemoController],
  providers: [
    DemoAccountsService,
    DemoDataService,
    { provide: APP_GUARD, useClass: DemoLimitGuard },
  ],
})
export class DemoModule {}
