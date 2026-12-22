import { EntityManager } from 'typeorm';
import { OrderItem } from './entities/order-item.entity';
import { Order } from './entities/order.entity';

/**
 * Locks an order until the transaction ends, then loads its items. Paying,
 * collecting, refunding and expiring all start here, so none of them can act
 * on an order that another one is changing.
 */
export async function lockOrder(
  manager: EntityManager,
  orderId: string,
): Promise<Order | null> {
  const order = await manager.findOne(Order, {
    where: { id: orderId },
    lock: { mode: 'pessimistic_write' },
  });
  if (order) order.items = await manager.findBy(OrderItem, { orderId });
  return order;
}
