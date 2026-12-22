import { canReadOrder } from './order-access';

describe('canReadOrder', () => {
  const online = { userId: 'alice', placedBy: null };
  const counter = { userId: 'alice', placedBy: 'cashier' };
  const walkIn = { userId: null, placedBy: 'cashier' };

  it.each([
    ['the owner', 'online', { id: 'alice', role: 'Student' }, online, true],
    ['a student', "another's", { id: 'bob', role: 'Student' }, online, false],
    ['a student', 'a walk-in', { id: 'bob', role: 'Student' }, walkIn, false],
    ['a cashier', 'an online', { id: 'c', role: 'Cashier' }, online, false],
    ['a cashier', 'a counter', { id: 'c', role: 'Cashier' }, counter, true],
    ['a cashier', 'a walk-in', { id: 'c', role: 'Cashier' }, walkIn, true],
    ['kitchen staff', 'any', { id: 'k', role: 'KitchenStaff' }, walkIn, false],
    ['an admin', 'any', { id: 'a', role: 'Admin' }, online, true],
  ])('%s reading %s order', (_who, _what, user, order, expected) =>
    expect(canReadOrder(order, user)).toBe(expected),
  );
});
