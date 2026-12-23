import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Not, Repository } from 'typeorm';
import { Menu } from './entities/menu.entity';
import { Dish } from './entities/dish.entity';
import { OrderItem } from '../orders/entities/order-item.entity';
import { CreateMenuDto, CreateDishDto, UpdateDishDto } from './dto/menus.dto';
import { StockService, applyStock } from './stock.service';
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
    private readonly stock: StockService,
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
      await this.stock.set(savedDish.id, savedDish.preparedQuantity);
    }

    return savedDish;
  }

  async editDish(dishId: string, dto: UpdateDishDto): Promise<Dish> {
    const { addedQuantity, preparedQuantity, isSoldOut, ...fields } = dto;

    // Locked, so no order is saved between reading the numbers and changing them.
    const { change, menuIsActive } =
      await this.dishRepository.manager.transaction(async (manager) => {
        const dish = await manager.findOne(Dish, {
          where: { id: dishId },
          lock: { mode: 'pessimistic_write' },
        });
        if (!dish) {
          throw new NotFoundException(`Dish with ID ${dishId} not found`);
        }
        const before = dish.preparedQuantity;
        const committed = await this.stock.countCommitted(dishId, manager);

        if (addedQuantity !== undefined) {
          // What was left when staff took the dish off sale is written off.
          dish.preparedQuantity =
            (dish.salesStopped ? committed : before) + addedQuantity;
          dish.salesStopped = false;
        } else if (preparedQuantity !== undefined) {
          dish.preparedQuantity = preparedQuantity;
        }
        if (isSoldOut !== undefined) dish.salesStopped = isSoldOut;

        Object.assign(dish, fields);
        applyStock(dish, dish.preparedQuantity - committed);
        await manager.save(dish);
        const menu = await manager.findOneByOrFail(Menu, { id: dish.menuId });
        return {
          change: dish.preparedQuantity - before,
          menuIsActive: menu.isActive,
        };
      });

    if (menuIsActive) {
      // Changed, not set: an order may hold portions that are not saved yet.
      await this.stock.add(dishId, change);
      void this.kitchenService.triggerDishUpdate(dishId);
    }
    return this.dishRepository.findOneByOrFail({ id: dishId });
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
      await this.stock.forget(dish.id);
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

    // A menu that is published again stays active, or orders would be refused.
    await this.menuRepository.update(
      { isActive: true, id: Not(menuId) },
      { isActive: false },
    );

    menu.isActive = true;
    const savedMenu = await this.menuRepository.save(menu);

    for (const dish of menu.dishes) {
      // Rebuilt from the orders, in case the menu was published before.
      await this.stock.forget(dish.id);
      await this.stock.remaining(dish);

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

    for (const dish of menu.dishes) {
      await this.stock.forget(dish.id);
    }

    return savedMenu;
  }

  async markDishSoldOut(dishId: string): Promise<Dish> {
    return this.editDish(dishId, { isSoldOut: true });
  }

  async getActiveMenu(dietaryTags?: string[]): Promise<any> {
    const menu = await this.menuRepository.findOne({
      where: { isActive: true },
      relations: { dishes: true },
    });

    if (!menu) {
      return null;
    }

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

    return {
      ...menu,
      dishes: await Promise.all(dishes.map((dish) => this.withLiveStock(dish))),
    };
  }

  /** The counter decides what is sold out; reading it changes nothing. */
  private async withLiveStock(dish: Dish) {
    const liveQuantity = await this.stock.remaining(dish);
    return { ...dish, liveQuantity, isSoldOut: liveQuantity <= 0 };
  }

  async reservePortions(dishId: string, quantity: number): Promise<number> {
    const left = await this.stock.reserve(dishId, quantity);
    void this.kitchenService.triggerDishUpdate(dishId);
    return left;
  }

  async releasePortions(dishId: string, quantity: number): Promise<void> {
    await this.stock.add(dishId, quantity);
    void this.kitchenService.triggerDishUpdate(dishId);
  }

  /** The last check before an order is saved. */
  claimPortions(
    manager: EntityManager,
    items: Array<{ dishId: string; quantity: number }>,
  ): Promise<void> {
    return this.stock.claim(manager, items);
  }

  /** Drops a counter that turned out to be wrong, so it is counted again. */
  async recountPortions(dishId: string): Promise<void> {
    await this.stock.forget(dishId);
    void this.kitchenService.triggerDishUpdate(dishId);
  }

  async getAllMenus(): Promise<Menu[]> {
    const menus = await this.menuRepository.find({
      order: { publishDate: 'DESC' },
      relations: { dishes: true },
    });

    return Promise.all(
      menus.map(async (menu) =>
        menu.isActive
          ? {
              ...menu,
              dishes: await Promise.all(
                menu.dishes.map((dish) => this.withLiveStock(dish)),
              ),
            }
          : menu,
      ),
    );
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
