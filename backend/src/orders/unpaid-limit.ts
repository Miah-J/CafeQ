import { ConflictException } from '@nestjs/common';
import { EntityManager } from 'typeorm';

/**
 * Portions one person can hold in unpaid online orders. Without a limit, one
 * student could keep a whole dish off the menu without paying for it.
 */
export const MAX_UNPAID_PORTIONS = 10;

/** Makes orders by the same person wait for each other. */
export async function lockCustomer(
  manager: EntityManager,
  userId: string,
): Promise<void> {
  // NO KEY: saving a payment or order for this user is not held up.
  await manager.query('SELECT 1 FROM users WHERE id = $1 FOR NO KEY UPDATE', [
    userId,
  ]);
}

/** Counter sales are not counted: a cashier is there to take the money. */
export async function checkUnpaidPortions(
  db: Pick<EntityManager, 'query'>,
  userId: string,
  wanted: number,
): Promise<void> {
  const [{ held }] = await db.query<Array<{ held: number }>>(
    `SELECT COALESCE(SUM(item.quantity), 0)::int AS held
     FROM orders o JOIN order_items item ON item.order_id = o.id
     WHERE o.user_id = $1 AND o.status = 'PENDING' AND o.placed_by IS NULL`,
    [userId],
  );
  if (held + wanted <= MAX_UNPAID_PORTIONS) return;
  throw new ConflictException(
    held === 0
      ? `You can hold up to ${MAX_UNPAID_PORTIONS} unpaid portions at a time. Please order fewer.`
      : `You have ${held} unpaid ${held === 1 ? 'portion' : 'portions'} and can hold up to ${MAX_UNPAID_PORTIONS}. Pay for them first, or try again in a few minutes.`,
  );
}
