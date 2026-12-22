import type { PublicUser } from '../users/users.service';
import type { Order } from './entities/order.entity';

type Reader = Pick<PublicUser, 'id' | 'role'>;

export const isOrderOwner = (
  order: Pick<Order, 'userId'>,
  user: Pick<PublicUser, 'id'>,
): boolean => order.userId !== null && order.userId === user.id;

/** Owners read their own orders, cashiers read counter orders, admins all. */
export function canReadOrder(
  order: Pick<Order, 'userId' | 'placedBy'>,
  user: Reader,
): boolean {
  if (user.role === 'Admin' || isOrderOwner(order, user)) return true;
  return (
    user.role === 'Cashier' &&
    (order.userId === null || order.placedBy !== null)
  );
}
