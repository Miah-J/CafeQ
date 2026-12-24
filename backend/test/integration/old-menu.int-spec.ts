import { MenusService } from '../../src/menus/menus.service';
import { StockService } from '../../src/menus/stock.service';
import { Account, Harness, startHarness } from './harness';

describe('dishes of a menu that was replaced', () => {
  let h: Harness;
  let menus: MenusService;
  let alice: Account;
  let cashier: Account;
  let dish: { id: string };

  beforeAll(async () => {
    h = await startHarness();
    menus = h.app.get(MenusService);
  });
  afterAll(() => h?.stop());
  beforeEach(async () => {
    await h.reset();
    alice = await h.student({ balance: 1000 });
    cashier = await h.staff('Cashier');
    dish = await h.dish({ price: 250, portions: 5 });
  });

  const publishNext = async () => {
    const menu = await menus.createMenu({ publishDate: '2026-01-16' });
    await menus.publishMenu(menu.id);
  };
  const online = () =>
    h.post(
      '/orders',
      { items: [{ dishId: dish.id, quantity: 2 }] },
      alice.token,
    );
  const atTheCounter = () =>
    h.post(
      '/orders/cashier',
      { items: [{ dishId: dish.id, quantity: 2 }], paymentMethod: 'CASH' },
      cashier.token,
    );
  const count = async (table: string) => {
    const [{ n }] = await h.db.query<Array<{ n: number }>>(
      `SELECT COUNT(*)::int AS n FROM ${table}`,
    );
    return n;
  };
  const counter = () => h.redis.get(`dish:availability:${dish.id}`);
  const pause = () => new Promise((resolve) => setTimeout(resolve, 300));

  it.each([
    ['an online order', online],
    ['a cashier order', atTheCounter],
  ])('refuses %s and gives its portions back', async (_, place) => {
    await publishNext();
    // A counter that outlived its menu, as after a crash.
    await h.redis.set(`dish:availability:${dish.id}`, 5);
    const res = await place().expect(400);
    expect((res.body as { message: string }).message).toMatch(
      /^Dish \w+ is no longer on the menu$/,
    );
    expect(await count('orders')).toBe(0);
    expect(await count('payments')).toBe(0);
    expect(await counter()).toBe('5');
  });

  it.each([
    ['an online order', online],
    ['a cashier order', atTheCounter],
  ])('refuses %s that meets a menu being replaced', async (_, place) => {
    let placed: Promise<{ status: number }> | undefined;
    await h.db.transaction(async (manager) => {
      await manager.query('UPDATE menus SET is_active = false');
      placed = place().then((res) => res);
      // Long enough to reach the menu, which is still active for others.
      await pause();
    });
    expect((await placed)?.status).toBe(400);
    expect(await count('orders')).toBe(0);
    expect(await counter()).toBe('5');
  });

  it('publishes the next menu only after an order that came first', async () => {
    let published = false;
    let publishing: Promise<void> | undefined;
    await h.db.transaction(async (manager) => {
      await h.app
        .get(StockService)
        .claim(manager, [{ dishId: dish.id, quantity: 1 }]);
      publishing = publishNext().then(() => {
        published = true;
      });
      await pause();
      expect(published).toBe(false);
    });
    await publishing;
    expect(published).toBe(true);
  });

  it('takes orders while the same menu is published again', async () => {
    const [{ id }] = await h.db.query<Array<{ id: string }>>(
      'SELECT id FROM menus',
    );
    const big = await h.dish({ price: 10, portions: 500 });
    const buyers = await Promise.all(
      Array.from({ length: 5 }, () => h.student()),
    );
    const statuses: number[] = [];
    let done = false;
    const buying = Promise.all(
      buyers.map(async ({ token }) => {
        for (let i = 0; i < 10; i++) {
          const res = await h.post(
            '/orders',
            { items: [{ dishId: big.id, quantity: 1 }] },
            token,
          );
          statuses.push(res.status);
        }
      }),
    ).finally(() => (done = true));
    while (!done) await menus.publishMenu(id);
    await buying;
    expect(statuses).toEqual(Array(50).fill(201));
  });

  describe('that were already paid for', () => {
    const paidOrder = async () => {
      const { id } = await h.order(alice.token, dish.id, 2);
      await h
        .post(
          '/payments/pay',
          { orderId: id, method: 'WALLET', useWallet: true },
          alice.token,
        )
        .expect(201);
      await publishNext();
      return id;
    };
    const statusOf = async (id: string) => {
      const [row] = await h.db.query<Array<{ status: string }>>(
        'SELECT status FROM orders WHERE id = $1',
        [id],
      );
      return row.status;
    };

    it('can still be collected', async () => {
      const id = await paidOrder();
      const [item] = await h.db.query<Array<{ id: string }>>(
        'SELECT id FROM order_items',
      );
      const staff = await h.staff('ServingStaff');
      await h
        .post(`/collection/collect/${item.id}`, {}, staff.token)
        .expect(201);
      expect(await statusOf(id)).toBe('COLLECTED');
    });

    it('can still be refunded', async () => {
      const id = await paidOrder();
      const admin = await h.staff('Admin');
      await h.post(`/refund/order/${id}`, {}, admin.token).expect(201);
      expect(await statusOf(id)).toBe('REFUNDED');
      const res = await h.get('/payments/wallet/balance', alice.token);
      expect(res.body).toMatchObject({ balance: 1000 });
    });
  });
});
