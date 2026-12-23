import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import { Menu } from '../menus/entities/menu.entity';
import { Dish } from '../menus/entities/dish.entity';
import { OrderItem } from '../orders/entities/order-item.entity';
import { StockService } from '../menus/stock.service';
import { KitchenGateway } from './kitchen.gateway';

export interface PreparationTicket {
  orderId: string;
  referenceCode: string;
  createdAt: Date;
  status: string;
  items: Array<{
    itemId: string;
    dishId: string;
    dishName: string;
    quantity: number;
    status: string;
  }>;
}

@Injectable()
export class KitchenService {
  private readonly logger = new Logger(KitchenService.name);

  constructor(
    @InjectRepository(Menu)
    private readonly menuRepository: Repository<Menu>,
    @InjectRepository(Dish)
    private readonly dishRepository: Repository<Dish>,
    @InjectRepository(OrderItem)
    private readonly orderItemRepository: Repository<OrderItem>,
    private readonly stock: StockService,
    private readonly kitchenGateway: KitchenGateway,
  ) {}

  async getActiveMenuDishes() {
    const activeMenu = await this.menuRepository.findOne({
      where: { isActive: true },
      relations: { dishes: true },
    });

    if (!activeMenu) {
      return [];
    }

    const dishesWithStats = [];
    for (const dish of activeMenu.dishes) {
      const confirmedOrderCount = await this.stock.countPaid(dish.id);
      const remaining = await this.stock.remaining(dish);
      dishesWithStats.push({
        dishId: dish.id,
        name: dish.name,
        description: dish.description,
        preparedQuantity: dish.preparedQuantity,
        confirmedOrderCount,
        remaining,
        isSoldOut: remaining <= 0,
      });
    }

    return dishesWithStats;
  }

  async triggerDishUpdate(dishId: string) {
    try {
      const dish = await this.dishRepository.findOne({
        where: { id: dishId },
        relations: { menu: true },
      });
      // Reading the count would put a dish from an old menu back on sale.
      if (!dish?.menu.isActive) return;

      const confirmed = await this.stock.countPaid(dishId);
      const remaining = await this.stock.remaining(dish);
      this.kitchenGateway.emitDishUpdated({
        dishId,
        prepared: dish.preparedQuantity,
        confirmed,
        remaining,
        soldOut: remaining <= 0,
      });
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      this.logger.error(
        `Failed to trigger dish update for ${dishId}: ${errMsg}`,
      );
    }
  }

  async getActivePreparationTickets() {
    const items = await this.orderItemRepository.find({
      where: {
        status: 'PENDING',
        order: {
          status: In(['CONFIRMED', 'PARTIALLY_COLLECTED']),
        },
      },
      relations: {
        order: {
          referenceNumber: true,
        },
      },
      order: {
        order: {
          createdAt: 'ASC',
        },
      },
    });

    const ticketsMap = new Map<string, PreparationTicket>();
    for (const item of items) {
      const order = item.order;
      const refCode = order.referenceNumber
        ? order.referenceNumber.referenceCode
        : 'N/A';

      const dish = await this.dishRepository.findOne({
        where: { id: item.dishId },
      });
      const dishName = dish ? dish.name : 'Unknown Dish';

      let ticket = ticketsMap.get(order.id);
      if (!ticket) {
        ticket = {
          orderId: order.id,
          referenceCode: refCode,
          createdAt: order.createdAt,
          status: order.status,
          items: [],
        };
        ticketsMap.set(order.id, ticket);
      }

      ticket.items.push({
        itemId: item.id,
        dishId: item.dishId,
        dishName: dishName,
        quantity: item.quantity,
        status: item.status,
      });
    }

    return Array.from(ticketsMap.values());
  }
}
