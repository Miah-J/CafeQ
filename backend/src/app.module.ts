import { Module } from '@nestjs/common';
import { ConditionalModule, ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerModule } from '@nestjs/throttler';
import { DbModule } from './db/db.module';
import { UsersModule } from './users/users.module';
import { AuthModule } from './auth/auth.module';
import { MenusModule } from './menus/menus.module';
import { OrdersModule } from './orders/orders.module';
import { PaymentsModule } from './payments/payments.module';
import { CollectionModule } from './collection/collection.module';
import { KitchenModule } from './kitchen/kitchen.module';
import { RefundModule } from './refund/refund.module';
import { LoyaltyModule } from './loyalty/loyalty.module';
import { AnalyticsModule } from './analytics/analytics.module';
import { DemoModule } from './demo/demo.module';
import { HealthModule } from './health/health.module';
import configuration from './config/configuration';
import { validateEnv } from './config/env.validation';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: '../.env',
      // Tests must never pick up a developer's own settings.
      ignoreEnvFile: process.env.NODE_ENV === 'test',
      validate: validateEnv,
      load: [configuration],
    }),
    ScheduleModule.forRoot(),
    // Applies where ThrottlerGuard is used: per IP address and route.
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 10 }]),
    DbModule,
    UsersModule,
    AuthModule,
    MenusModule,
    OrdersModule,
    PaymentsModule,
    CollectionModule,
    KitchenModule,
    RefundModule,
    LoyaltyModule,
    AnalyticsModule,
    HealthModule,
    // Without the setting, none of its routes or jobs exist.
    ConditionalModule.registerWhen(
      DemoModule,
      (env) => env.DEMO_MODE?.trim() === 'true',
      { debug: false },
    ),
  ],
})
export class AppModule {}
