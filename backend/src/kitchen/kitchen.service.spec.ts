import { Test, TestingModule } from '@nestjs/testing';
import { KitchenService } from './kitchen.service';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Menu } from '../menus/entities/menu.entity';
import { Dish } from '../menus/entities/dish.entity';
import { OrderItem } from '../orders/entities/order-item.entity';
import { StockService } from '../menus/stock.service';
import { KitchenGateway } from './kitchen.gateway';

describe('KitchenService', () => {
  let service: KitchenService;
  let menuRepoMock: Record<string, jest.Mock>;
  let dishRepoMock: Record<string, jest.Mock>;
  let orderItemRepoMock: Record<string, jest.Mock>;
  let kitchenGatewayMock: Record<string, jest.Mock>;
  let stockMock: Record<string, jest.Mock>;

  beforeEach(async () => {
    menuRepoMock = {
      findOne: jest.fn(),
    };
    dishRepoMock = {
      findOne: jest.fn(),
    };
    orderItemRepoMock = {};
    stockMock = { countPaid: jest.fn(), remaining: jest.fn() };
    kitchenGatewayMock = {
      emitDishUpdated: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        KitchenService,
        { provide: getRepositoryToken(Menu), useValue: menuRepoMock },
        { provide: getRepositoryToken(Dish), useValue: dishRepoMock },
        { provide: getRepositoryToken(OrderItem), useValue: orderItemRepoMock },
        { provide: StockService, useValue: stockMock },
        { provide: KitchenGateway, useValue: kitchenGatewayMock },
      ],
    }).compile();

    service = module.get<KitchenService>(KitchenService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('getActiveMenuDishes', () => {
    it('should return empty list if no active menu', async () => {
      menuRepoMock.findOne.mockResolvedValue(null);
      const res = await service.getActiveMenuDishes();
      expect(res).toEqual([]);
    });

    it('should aggregate dish details and count confirmed quantities', async () => {
      const mockActiveMenu = {
        id: 'menu-1',
        dishes: [
          {
            id: 'dish-1',
            name: 'Pilau',
            preparedQuantity: 50,
            isSoldOut: false,
          },
        ],
      };
      menuRepoMock.findOne.mockResolvedValue(mockActiveMenu);
      stockMock.countPaid.mockResolvedValue(10);
      stockMock.remaining.mockResolvedValue(38);

      const res = await service.getActiveMenuDishes();

      expect(res.length).toBe(1);
      expect(res[0].dishId).toBe('dish-1');
      expect(res[0].confirmedOrderCount).toBe(10);
      expect(res[0].remaining).toBe(38);
      expect(res[0].isSoldOut).toBe(false);
    });
  });

  describe('triggerDishUpdate', () => {
    it('should fetch stats and emit websocket event', async () => {
      const mockDish = {
        id: 'dish-1',
        name: 'Pilau',
        preparedQuantity: 50,
        isSoldOut: false,
        menu: { isActive: true },
      };
      dishRepoMock.findOne.mockResolvedValue(mockDish);
      stockMock.countPaid.mockResolvedValue(15);
      stockMock.remaining.mockResolvedValue(33);

      await service.triggerDishUpdate('dish-1');

      expect(kitchenGatewayMock.emitDishUpdated).toHaveBeenCalledWith({
        dishId: 'dish-1',
        prepared: 50,
        confirmed: 15,
        remaining: 33,
        soldOut: false,
      });
    });
  });
});
