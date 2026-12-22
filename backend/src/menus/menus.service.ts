import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Menu } from './entities/menu.entity';
import { Dish } from './entities/dish.entity';
import { OrderItem } from '../orders/entities/order-item.entity';
import { CreateMenuDto, CreateDishDto, UpdateDishDto } from './dto/menus.dto';
import { RedisService } from '../db/redis.service';
import { KitchenService } from '../kitchen/kitchen.service';

@Injectable()
export class MenusService {
  constructor(
    @InjectRepository(Menu)
    private readonly menuRepository: Repository<Menu>,
    @InjectRepository(Dish)
    private readonly dishRepository: Repository<Dish>,
    @InjectRepository(OrderItem)
    private readonly orderItemRepository: Repository<OrderItem>,
    private readonly redisService: RedisService,
    private readonly kitchenService: KitchenService,
  ) {}

  async createMenu(dto: CreateMenuDto): Promise<Menu> {
    const existing = await this.menuRepository.findOne({
      where: { publishDate: dto.publishDate },
    });
    if (existing) {
      throw new BadRequestException(
        `Menu for date ${dto.publishDate} already exists`,
      );
    }
    const menu = this.menuRepository.create({
      publishDate: dto.publishDate,
      isActive: false,
    });
    return this.menuRepository.save(menu);
  }

  async addDish(menuId: string, dto: CreateDishDto): Promise<Dish> {
    const menu = await this.menuRepository.findOne({ where: { id: menuId } });
    if (!menu) {
      throw new NotFoundException(`Menu with ID ${menuId} not found`);
    }

    const isLow = dto.preparedQuantity > 0 && dto.preparedQuantity <= 15;
    const dish = this.dishRepository.create({
      ...dto,
      menuId,
      isSoldOut: dto.preparedQuantity <= 0,
      soldOutAt: dto.preparedQuantity <= 0 ? new Date() : null,
      lowStockAt: isLow ? new Date() : null,
    });
    const savedDish = await this.dishRepository.save(dish);

    if (menu.isActive) {
      const redis = this.redisService.getClient();
      const key = `dish:availability:${savedDish.id}`;
      await redis.set(key, savedDish.preparedQuantity);
    }

    return savedDish;
  }

  async editDish(dishId: string, dto: UpdateDishDto): Promise<Dish> {
    const dish = await this.dishRepository.findOne({
      where: { id: dishId },
      relations: { menu: true },
    });
    if (!dish) {
      throw new NotFoundException(`Dish with ID ${dishId} not found`);
    }

    // 1. Calculate confirmed orders count for this dish
    const result = await this.orderItemRepository
      .createQueryBuilder('oi')
      .select('SUM(oi.quantity)', 'sum')
      .innerJoin('oi.order', 'o')
      .where('oi.dishId = :dishId', { dishId: dish.id })
      .andWhere('o.status IN (:...statuses)', {
        statuses: ['CONFIRMED', 'PARTIALLY_COLLECTED', 'COLLECTED'],
      })
      .getRawOne<{ sum: string | null }>();
    const count = result?.sum ? parseInt(result.sum, 10) : 0;

    let newPreparedQuantity = dish.preparedQuantity;
    let remaining = 0;

    if (dto.addedQuantity !== undefined) {
      newPreparedQuantity = dish.preparedQuantity + dto.addedQuantity;
      
      const redis = this.redisService.getClient();
      const key = `dish:availability:${dish.id}`;
      const liveVal = await redis.get(key);
      let currentLive = 0;
      if (liveVal !== null) {
        currentLive = parseInt(liveVal, 10);
        if (isNaN(currentLive)) {
          currentLive = Math.max(0, dish.preparedQuantity - count);
        }
      } else {
        currentLive = Math.max(0, dish.preparedQuantity - count);
      }
      remaining = Math.max(0, currentLive + dto.addedQuantity);
      dish.preparedQuantity = newPreparedQuantity;
    } else {
      newPreparedQuantity = dto.preparedQuantity !== undefined ? dto.preparedQuantity : dish.preparedQuantity;
      remaining = Math.max(0, newPreparedQuantity - count);
    }

    // 2. Adjust isSoldOut, soldOutAt and lowStockAt based on either explicit flag or portion adjustment
    if (dto.isSoldOut !== undefined) {
      dish.isSoldOut = dto.isSoldOut;
      if (dto.isSoldOut) {
        dish.soldOutAt = new Date();
        dish.lowStockAt = null;
      } else {
        dish.soldOutAt = null;
        const testRemaining = dto.addedQuantity !== undefined ? remaining : Math.max(0, newPreparedQuantity - count);
        if (testRemaining > 0 && testRemaining <= 15) {
          dish.lowStockAt = dish.lowStockAt || new Date();
        } else {
          dish.lowStockAt = null;
        }
      }
    } else {
      if (remaining <= 0) {
        dish.isSoldOut = true;
        dish.soldOutAt = new Date();
        dish.lowStockAt = null;
      } else if (remaining <= 15) {
        dish.isSoldOut = false;
        dish.soldOutAt = null;
        dish.lowStockAt = dish.lowStockAt || new Date();
      } else {
        dish.isSoldOut = false;
        dish.soldOutAt = null;
        dish.lowStockAt = null;
      }
    }

    // 3. Assign other fields (destructuring addedQuantity so it is not copied to the entity) and save
    const { addedQuantity, ...otherDto } = dto;
    Object.assign(dish, otherDto);
    const savedDish = await this.dishRepository.save(dish);

    if (dish.menu.isActive) {
      const redis = this.redisService.getClient();
      const key = `dish:availability:${dish.id}`;

      if (dish.isSoldOut) {
        await redis.set(key, 0);
      } else {
        await redis.set(key, remaining);
      }

      void this.kitchenService.triggerDishUpdate(dish.id);
    }

    return savedDish;
  }

  async deleteDish(dishId: string): Promise<{ message: string }> {
    const dish = await this.dishRepository.findOne({
      where: { id: dishId },
      relations: { menu: true },
    });
    if (!dish) {
      throw new NotFoundException(`Dish with ID ${dishId} not found`);
    }

    // Check if the dish has already been ordered by counting references in order_items
    const orderCount = await this.orderItemRepository.count({
      where: { dishId },
    });
    if (orderCount > 0) {
      throw new BadRequestException(
        'Cannot delete a dish that has already been ordered. Please flag it as sold out instead.',
      );
    }

    await this.dishRepository.remove(dish);

    if (dish.menu.isActive) {
      const redis = this.redisService.getClient();
      await redis.del(`dish:availability:${dish.id}`);
    }

    return { message: 'Dish removed successfully' };
  }

  async publishMenu(menuId: string): Promise<Menu> {
    const menu = await this.menuRepository.findOne({
      where: { id: menuId },
      relations: { dishes: true },
    });
    if (!menu) {
      throw new NotFoundException(`Menu with ID ${menuId} not found`);
    }

    await this.menuRepository.update({ isActive: true }, { isActive: false });

    menu.isActive = true;
    const savedMenu = await this.menuRepository.save(menu);

    const redis = this.redisService.getClient();
    for (const dish of menu.dishes) {
      const key = `dish:availability:${dish.id}`;
      await redis.set(key, dish.isSoldOut ? 0 : dish.preparedQuantity);

      // Clear low stock and sold out timestamps on publish
      dish.lowStockAt = null;
      dish.soldOutAt = null;
      await this.dishRepository.save(dish);
    }

    return savedMenu;
  }

  async unpublishMenu(menuId: string): Promise<Menu> {
    const menu = await this.menuRepository.findOne({
      where: { id: menuId },
      relations: { dishes: true },
    });
    if (!menu) {
      throw new NotFoundException(`Menu with ID ${menuId} not found`);
    }

    menu.isActive = false;
    const savedMenu = await this.menuRepository.save(menu);

    const redis = this.redisService.getClient();
    for (const dish of menu.dishes) {
      const key = `dish:availability:${dish.id}`;
      await redis.del(key);
    }

    return savedMenu;
  }

  async markDishSoldOut(dishId: string): Promise<Dish> {
    const dish = await this.dishRepository.findOne({
      where: { id: dishId },
      relations: { menu: true },
    });
    if (!dish) {
      throw new NotFoundException(`Dish with ID ${dishId} not found`);
    }

    dish.isSoldOut = true;
    dish.soldOutAt = new Date();
    const savedDish = await this.dishRepository.save(dish);

    if (dish.menu.isActive) {
      const redis = this.redisService.getClient();
      await redis.set(`dish:availability:${dish.id}`, 0);
      
      void this.kitchenService.triggerDishUpdate(dish.id);
    }

    return savedDish;
  }

  async getActiveMenu(dietaryTags?: string[]): Promise<any> {
    const menu = await this.menuRepository.findOne({
      where: { isActive: true },
      relations: { dishes: true },
    });

    if (!menu) {
      return null;
    }

    const redis = this.redisService.getClient();
    const dishesWithLiveQuantity = [];

    // Filter dishes by dietary tags in memory if provided
    let dishes = menu.dishes;
    if (dietaryTags && dietaryTags.length > 0) {
      const lowerTags = dietaryTags.map((t) => t.toLowerCase());
      dishes = dishes.filter((dish) => {
        if (!dish.dietaryTags) return false;
        const dishTags = dish.dietaryTags.map((t) => t.toLowerCase());
        return lowerTags.every((tag) => dishTags.includes(tag));
      });
    }

    for (const dish of dishes) {
      const key = `dish:availability:${dish.id}`;
      const liveVal = await redis.get(key);

      let liveQuantity: number;
      if (liveVal === null || liveVal === 'NaN') {
        const result = await this.orderItemRepository
          .createQueryBuilder('oi')
          .select('SUM(oi.quantity)', 'sum')
          .innerJoin('oi.order', 'o')
          .where('oi.dishId = :dishId', { dishId: dish.id })
          .andWhere('o.status IN (:...statuses)', {
            statuses: ['CONFIRMED', 'PARTIALLY_COLLECTED', 'COLLECTED'],
          })
          .getRawOne<{ sum: string | null }>();
        const count = result?.sum ? parseInt(result.sum, 10) : 0;
        liveQuantity = dish.isSoldOut ? 0 : Math.max(0, (dish.preparedQuantity || 0) - count);
        await redis.set(key, liveQuantity);
      } else {
        liveQuantity = parseInt(liveVal, 10);
        if (isNaN(liveQuantity)) {
          const result = await this.orderItemRepository
            .createQueryBuilder('oi')
            .select('SUM(oi.quantity)', 'sum')
            .innerJoin('oi.order', 'o')
            .where('oi.dishId = :dishId', { dishId: dish.id })
            .andWhere('o.status IN (:...statuses)', {
              statuses: ['CONFIRMED', 'PARTIALLY_COLLECTED', 'COLLECTED'],
            })
            .getRawOne<{ sum: string | null }>();
          const count = result?.sum ? parseInt(result.sum, 10) : 0;
          liveQuantity = dish.isSoldOut ? 0 : Math.max(0, (dish.preparedQuantity || 0) - count);
          await redis.set(key, liveQuantity);
        }
      }

      if (dish.isSoldOut && liveQuantity > 0) {
        dish.isSoldOut = false;
        dish.soldOutAt = null;
        if (liveQuantity <= 15) {
          dish.lowStockAt = dish.lowStockAt || new Date();
        } else {
          dish.lowStockAt = null;
        }
        await this.dishRepository.save(dish);
        void this.kitchenService.triggerDishUpdate(dish.id);
      } else if (!dish.isSoldOut && liveQuantity <= 0) {
        dish.isSoldOut = true;
        dish.soldOutAt = dish.soldOutAt || new Date();
        dish.lowStockAt = null;
        await this.dishRepository.save(dish);
        void this.kitchenService.triggerDishUpdate(dish.id);
      }

      dishesWithLiveQuantity.push({
        ...dish,
        liveQuantity: Math.max(0, liveQuantity),
        isSoldOut: dish.isSoldOut || liveQuantity <= 0,
      });
    }

    return {
      ...menu,
      dishes: dishesWithLiveQuantity,
    };
  }

  private async updateThresholdTimestamps(dishId: string, remainingQty: number) {
    const dish = await this.dishRepository.findOne({ where: { id: dishId } });
    if (!dish) return;

    if (remainingQty <= 0) {
      dish.isSoldOut = true;
      if (!dish.soldOutAt) {
        dish.soldOutAt = new Date();
      }
      dish.lowStockAt = null;
    } else if (remainingQty <= 15) {
      dish.isSoldOut = false;
      dish.soldOutAt = null;
      if (!dish.lowStockAt) {
        dish.lowStockAt = new Date();
      }
    } else {
      dish.isSoldOut = false;
      dish.soldOutAt = null;
      dish.lowStockAt = null;
    }
    await this.dishRepository.save(dish);
  }

  async reservePortions(dishId: string, quantity: number): Promise<number> {
    const redis = this.redisService.getClient();
    const key = `dish:availability:${dishId}`;

    const script = `
      local key = KEYS[1]
      local quantity = tonumber(ARGV[1])
      local current = redis.call('GET', key)
      if not current then
          return -1
      end
      current = tonumber(current)
      if current >= quantity then
          local next_val = redis.call('DECRBY', key, quantity)
          return next_val
      else
          return -2
      end
    `;

    const result = await redis.eval(script, 1, key, quantity);
    const code = Number(result);

    if (code === -1) {
      const dish = await this.dishRepository.findOne({
        where: { id: dishId },
        relations: { menu: true },
      });
      if (!dish) {
        throw new NotFoundException(`Dish with ID ${dishId} not found`);
      }
      if (!dish.menu.isActive) {
        throw new BadRequestException('Dish is not on an active menu');
      }

      const initialQuantity = dish.isSoldOut ? 0 : dish.preparedQuantity;
      await redis.set(key, initialQuantity);

      const retryResult = await redis.eval(script, 1, key, quantity);
      const retryCode = Number(retryResult);
      if (retryCode === -2) {
        throw new BadRequestException(
          `Insufficient portions left for dish: ${dish.name}`,
        );
      }
      await this.updateThresholdTimestamps(dishId, retryCode);
      void this.kitchenService.triggerDishUpdate(dishId);
      return retryCode;
    }

    if (code === -2) {
      const dish = await this.dishRepository.findOne({ where: { id: dishId } });
      const dishName = dish ? dish.name : 'Selected dish';
      throw new BadRequestException(
        `Insufficient portions left for dish: ${dishName}`,
      );
    }

    await this.updateThresholdTimestamps(dishId, code);
    void this.kitchenService.triggerDishUpdate(dishId);
    return code;
  }

  async releasePortions(dishId: string, quantity: number): Promise<number> {
    const redis = this.redisService.getClient();
    const key = `dish:availability:${dishId}`;
    const result = await redis.incrby(key, quantity);
    await this.updateThresholdTimestamps(dishId, result);
    void this.kitchenService.triggerDishUpdate(dishId);
    return result;
  }

  async getAllMenus(): Promise<Menu[]> {
    const menus = await this.menuRepository.find({
      order: { publishDate: 'DESC' },
      relations: { dishes: true },
    });

    const redis = this.redisService.getClient();
    for (const menu of menus) {
      if (menu.isActive) {
        for (const dish of menu.dishes) {
          const key = `dish:availability:${dish.id}`;
          const liveVal = await redis.get(key);
          if (liveVal !== null) {
            const liveQuantity = parseInt(liveVal, 10);
            if (!isNaN(liveQuantity)) {
              if (dish.isSoldOut && liveQuantity > 0) {
                dish.isSoldOut = false;
                dish.soldOutAt = null;
                if (liveQuantity <= 15) {
                  dish.lowStockAt = dish.lowStockAt || new Date();
                } else {
                  dish.lowStockAt = null;
                }
                await this.dishRepository.save(dish);
                void this.kitchenService.triggerDishUpdate(dish.id);
              } else if (!dish.isSoldOut && liveQuantity <= 0) {
                dish.isSoldOut = true;
                dish.soldOutAt = dish.soldOutAt || new Date();
                dish.lowStockAt = null;
                await this.dishRepository.save(dish);
                void this.kitchenService.triggerDishUpdate(dish.id);
              }
            }
          }
        }
      }
    }

    return menus;
  }

  async updateMenu(menuId: string, dto: CreateMenuDto): Promise<Menu> {
    const menu = await this.menuRepository.findOne({ where: { id: menuId } });
    if (!menu) {
      throw new NotFoundException(`Menu with ID ${menuId} not found`);
    }
    const existing = await this.menuRepository.findOne({
      where: { publishDate: dto.publishDate },
    });
    if (existing && existing.id !== menuId) {
      throw new BadRequestException(
        `Menu for date ${dto.publishDate} already exists`,
      );
    }
    menu.publishDate = dto.publishDate;
    return this.menuRepository.save(menu);
  }

  async deleteMenu(menuId: string): Promise<{ message: string }> {
    const menu = await this.menuRepository.findOne({ where: { id: menuId } });
    if (!menu) {
      throw new NotFoundException(`Menu with ID ${menuId} not found`);
    }
    if (menu.isActive) {
      throw new BadRequestException('Cannot delete an active menu');
    }
    await this.menuRepository.remove(menu);
    return { message: 'Menu deleted successfully' };
  }
}
