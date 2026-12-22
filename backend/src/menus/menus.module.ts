import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Menu } from './entities/menu.entity';
import { Dish } from './entities/dish.entity';
import { OrderItem } from '../orders/entities/order-item.entity';
import { MenusService } from './menus.service';
import { MenusController } from './menus.controller';
import { StockModule } from './stock.module';
import { KitchenModule } from '../kitchen/kitchen.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([Menu, Dish, OrderItem]),
    StockModule,
    KitchenModule,
  ],
  controllers: [MenusController],
  providers: [MenusService],
  exports: [MenusService],
})
export class MenusModule {}
