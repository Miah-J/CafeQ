import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { Dish } from '../menus/entities/dish.entity';

const TEXT = ['name', 'description', 'imageUrl', 'dietaryTags'] as const;
const LIMITS = {
  price: 5000,
  preparedQuantity: 500,
  addedQuantity: 500,
} as const;

/**
 * Every visitor of a demo sees the same menu. Staff can change its prices and
 * portions there, but not write or show something of their own.
 */
@Injectable()
export class DemoDishGuard implements CanActivate {
  constructor(
    private readonly config: ConfigService,
    private readonly db: DataSource,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (!this.config.getOrThrow<boolean>('demo.enabled')) return true;
    const { params, body } = context.switchToHttp().getRequest<{
      params: { dishId: string };
      body?: Record<string, unknown>;
    }>();
    const change = body ?? {};

    const dish = await this.db.manager.findOneBy(Dish, { id: params.dishId });
    // The form sends every field, so only a difference counts.
    const textOf = (value: unknown) =>
      JSON.stringify(
        Array.isArray(value) ? (value as string[]).toSorted() : value || null,
      );
    const same = (field: (typeof TEXT)[number]) =>
      textOf(change[field]) === textOf(dish?.[field]);
    if (dish && TEXT.some((field) => field in change && !same(field))) {
      throw new ForbiddenException(
        'In the demo you can change prices and portions, but not names, descriptions, tags or photos.',
      );
    }
    for (const [field, limit] of Object.entries(LIMITS)) {
      if (Math.abs(Number(change[field] ?? 0)) > limit) {
        throw new ForbiddenException(
          `That number is too high. The demo allows up to ${limit}.`,
        );
      }
    }
    return true;
  }
}
