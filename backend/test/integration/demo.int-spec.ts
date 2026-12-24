// Set before the app is imported, because it reads its settings then.
process.env.DEMO_MODE = 'true';
process.env.TRUSTED_PROXIES = '1';

import { SchedulerRegistry } from '@nestjs/schedule';
import { AnalyticsService } from '../../src/analytics/analytics.service';
import { EmailService } from '../../src/auth/email.service';
import { DemoDataService } from '../../src/demo/demo-data.service';
import { SAMPLE_MENU } from '../../src/demo/sample-days';
import { END_OF_DAY_REFUNDS } from '../../src/refund/refund.service';
import { Harness, startHarness } from './harness';

interface SignedIn {
  accessToken: string;
  user: { id: string; email: string; role: string; studentNumber: string };
}
interface LiveMenu {
  id: string;
  publishDate: string;
  dishes: Array<{
    id: string;
    name: string;
    price: string;
    liveQuantity: number;
    preparedQuantity: number;
    isSoldOut: boolean;
  }>;
}

describe('demo mode', () => {
  let h: Harness;
  let data: DemoDataService;
  let visitors = 0;

  beforeAll(async () => {
    h = await startHarness();
    data = h.app.get(DemoDataService, { strict: false });
  });
  afterAll(() => h?.stop());

  /** Each call comes from another address unless one is given. */
  const signIn = async (role: string, address?: string) => {
    visitors++;
    const response = await h
      .post('/demo/sign-in', { role })
      .set('X-Forwarded-For', address ?? `203.0.113.${visitors}`)
      .expect(200);
    return response.body as SignedIn;
  };
  const menu = async () => (await h.get('/menus/active')).body as LiveMenu;
  const count = async (sql: string, values: unknown[] = []) => {
    const [{ n }] = await h.db.query<[{ n: number }]>(
      `SELECT COUNT(*)::int AS n FROM ${sql}`,
      values,
    );
    return n;
  };
  const payFor = async (token: string, dishId: string) => {
    const { id } = await h.order(token, dishId);
    const paid = await h
      .post(
        '/payments/pay',
        { orderId: id, method: 'WALLET', useWallet: true },
        token,
      )
      .expect(201);
    return { id, code: (paid.body as { referenceCode: string }).referenceCode };
  };

  it.each([
    ['student', 'Student', '/payments/wallet/balance'],
    ['cashier', 'Cashier', '/menus/active'],
    ['kitchen', 'KitchenStaff', '/kitchen/tickets'],
    ['counter', 'ServingStaff', '/kitchen/tickets'],
    ['admin', 'Admin', '/analytics/dashboard'],
  ])('signs a visitor in as %s', async (role, expected, path) => {
    const session = await signIn(role);
    expect(session.user.role).toBe(expected);
    expect(JSON.stringify(session)).not.toMatch(/password|hash/i);
    await h.get(path, session.accessToken).expect(200);
  });

  it('refuses a role that does not exist', () =>
    h.post('/demo/sign-in', { role: 'owner' }).expect(400));

  it('gives every student an account and orders of their own', async () => {
    const [first, second] = [await signIn('student'), await signIn('student')];
    expect(first.user.id).not.toBe(second.user.id);

    const { dishes } = await menu();
    const { id } = await payFor(first.accessToken, dishes[0].id);
    await h.get(`/orders/${id}`, first.accessToken).expect(200);
    await h.get(`/orders/${id}`, second.accessToken).expect(404);
    const history = await h.get('/payments/history', second.accessToken);
    expect(history.body).toEqual([]);
  });

  it('has a menu, orders to cook and weeks of history', async () => {
    const { dishes } = await menu();
    expect(dishes.map(({ name }) => name).sort()).toEqual(
      SAMPLE_MENU.map(({ name }) => name).sort(),
    );
    const kitchen = await signIn('kitchen');
    const tickets = await h.get('/kitchen/tickets', kitchen.accessToken);
    expect((tickets.body as object[]).length).toBeGreaterThanOrEqual(5);

    const start = new Date(Date.now() - 27 * 24 * 60 * 60 * 1000);
    const analytics = h.app.get(AnalyticsService, { strict: false });
    const days = await analytics.getOrderOverview(start, new Date(), 'daily');
    expect(days.length).toBeGreaterThanOrEqual(26);
    // The first day is cut off at the time of day it is now.
    expect(days.slice(1).every(({ revenue }) => revenue > 0)).toBe(true);
    const inventory = await analytics.getInventoryStats(start, new Date());
    expect(inventory.length).toBeGreaterThanOrEqual(26);
    expect(inventory.every(({ prepared, sold }) => prepared >= sold)).toBe(
      true,
    );
  });

  it('keeps every wallet and points balance equal to its entries', async () => {
    expect(
      await count(`wallets w WHERE balance <> (
        SELECT COALESCE(SUM(amount), 0) FROM wallet_entries e
        WHERE e.user_id = w.user_id)`),
    ).toBe(0);
    expect(
      await count(`loyalty_accounts a WHERE points_balance <> (
        SELECT COALESCE(SUM(amount), 0) FROM loyalty_transactions t
        WHERE t.loyalty_account_id = a.id) OR points_balance < 0`),
    ).toBe(0);
  });

  it('adds nothing twice', async () => {
    const before = await count('orders');
    await data.upkeep();
    await data.upkeep();
    // Each upkeep may add one order to cook.
    expect((await count('orders')) - before).toBeLessThanOrEqual(2);
    expect(await count('menus WHERE is_active')).toBe(1);
  });

  it.each([
    ['post', '/auth/login'],
    ['post', '/auth/register'],
    ['post', '/auth/register/send-otp'],
    ['post', '/auth/forgot-password'],
    ['post', '/auth/reset-password'],
  ] as const)('closes %s %s', async (method, path) => {
    const response = await h.request(method, path).expect(403);
    expect(response.body).toMatchObject({
      message: 'This is switched off in the demo.',
    });
  });

  it('closes uploads, staff accounts and anything that shows free text', async () => {
    const { accessToken } = await signIn('admin');
    const { id } = await menu();
    const closed = [
      h.request('post', '/menus/upload-image'),
      h.request('post', '/auth/provision'),
      h.request('post', '/menus'),
      h.request('post', `/menus/${id}/dishes`),
      h.request('post', `/menus/${id}/unpublish`),
      h.request('patch', `/menus/${id}`),
      h.request('delete', `/menus/${id}`),
      h.request('post', '/analytics/academic-events'),
      h.request('post', '/refund/trigger'),
    ];
    for (const call of closed) {
      const { status } = await call.set(
        'Authorization',
        `Bearer ${accessToken}`,
      );
      expect(status).toBe(403);
    }
  });

  it('lets an admin change a price but not a name or photo', async () => {
    const { accessToken } = await signIn('admin');
    const [dish] = (await menu()).dishes;
    const change = (body: object) =>
      h
        .request('patch', `/menus/dishes/${dish.id}`)
        .set('Authorization', `Bearer ${accessToken}`)
        .send(body);
    await change({ name: 'Something rude' }).expect(403);
    await change({ imageUrl: 'https://example.com/x.png' }).expect(403);
    await change({ price: 999999 }).expect(403);
    await change({ name: dish.name, price: 10 }).expect(200);

    await data.resetMenu();
    const restored = (await menu()).dishes.find(({ id }) => id === dish.id)!;
    const sample = SAMPLE_MENU.find(({ name }) => name === dish.name)!;
    expect(Number(restored.price)).toBe(sample.price);
    expect(restored.liveQuantity).toBe(sample.preparedQuantity);
  });

  it('puts a dish back on sale some time after it sold out', async () => {
    const { accessToken } = await signIn('kitchen');
    const [dish] = (await menu()).dishes;
    await h
      .request('patch', `/menus/dishes/${dish.id}/sold-out`)
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);
    const soldOut = async () =>
      (await menu()).dishes.find(({ id }) => id === dish.id)!.isSoldOut;
    await data.upkeep();
    expect(await soldOut()).toBe(true);
    await h.db.query(
      `UPDATE dishes SET sold_out_at = now() - INTERVAL '11 minutes'
       WHERE id = $1`,
      [dish.id],
    );
    await data.upkeep();
    expect(await soldOut()).toBe(false);
  });

  it('starts a new day without touching an order in progress', async () => {
    const { accessToken } = await signIn('student');
    const before = await menu();
    const dishId = before.dishes[0].id;
    const waiting = await payFor(accessToken, dishId);
    await h.db.query(
      `UPDATE menus SET publish_date = publish_date - 60 WHERE is_active`,
    );
    await h.db.query(
      `UPDATE orders SET created_at = now() - INTERVAL '30 hours'
       WHERE status = 'COLLECTED' AND id IN
         (SELECT order_id FROM order_items WHERE dish_id = $1)`,
      [dishId],
    );
    await data.upkeep();

    const after = await menu();
    expect(after.id).toBe(before.id);
    expect(after.dishes.map(({ id }) => id).sort()).toEqual(
      before.dishes.map(({ id }) => id).sort(),
    );
    expect(after.publishDate).toBe(before.publishDate);
    const order = await h.get(`/orders/${waiting.id}`, accessToken);
    expect(order.body).toMatchObject({
      status: 'CONFIRMED',
      items: [{ dishId }],
    });
    await payFor(accessToken, dishId);
    expect(
      await count(
        `order_items item JOIN orders o ON o.id = item.order_id
         WHERE item.dish_id = $1 AND o.created_at < now() - INTERVAL '29 hours'`,
        [dishId],
      ),
    ).toBe(0);
    const [{ prepared, committed }] = await h.db.query<
      [{ prepared: number; committed: number }]
    >(
      `SELECT prepared_quantity AS prepared, (
         SELECT COALESCE(SUM(quantity), 0)::int FROM order_items item
         JOIN orders o ON o.id = item.order_id
         WHERE dish_id = dishes.id AND item.status <> 'REFUNDED'
           AND o.status NOT IN ('FAILED', 'EXPIRED', 'REFUNDED')) AS committed
       FROM dishes WHERE id = $1`,
      [dishId],
    );
    expect(prepared).toBeGreaterThanOrEqual(committed);
  });

  it('refunds a forgotten order and removes accounts after a day', async () => {
    const { accessToken, user } = await signIn('student');
    const { dishes } = await menu();
    const { id } = await payFor(accessToken, dishes[1].id);
    await h.db.query(
      `UPDATE orders SET created_at = now() - INTERVAL '3 hours' WHERE id = $1`,
      [id],
    );
    await data.upkeep();
    const order = await h.get(`/orders/${id}`, accessToken).expect(200);
    expect(order.body).toMatchObject({ status: 'REFUNDED' });
    const wallet = await h.get('/payments/wallet/balance', accessToken);
    expect(wallet.body).toEqual({ balance: 1000 });

    await h.db.query(
      `UPDATE users SET created_at = now() - INTERVAL '26 hours' WHERE id = $1`,
      [user.id],
    );
    await data.upkeep();
    expect(await count('users WHERE id = $1', [user.id])).toBe(0);
    expect(await count('orders WHERE id = $1', [id])).toBe(0);
  });

  it('sends no email or text', async () => {
    const sendMail = jest.fn();
    const email = h.app.get(EmailService, { strict: false });
    Object.assign(email, { transporter: { sendMail } });
    // The harness replaced this method on the instance.
    await EmailService.prototype.deliver.call(email, { to: 'a@example.com' });
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('does not refund everybody at midnight', () => {
    const jobs = h.app.get(SchedulerRegistry, { strict: false }).getCronJobs();
    expect([...jobs.keys()]).not.toContain(END_OF_DAY_REFUNDS);
  });

  it('limits one address without holding up the others', async () => {
    const busy = '198.51.100.1';
    const statuses = await Promise.all(
      Array.from({ length: 65 }, () =>
        h
          .post('/orders')
          .set('X-Forwarded-For', busy)
          .then(({ status }) => status),
      ),
    );
    expect(statuses.filter((status) => status === 429)).toHaveLength(5);
    await signIn('student', '198.51.100.2');
    // Reading has a limit of its own.
    await h.get('/menus/active').set('X-Forwarded-For', busy).expect(200);
  });

  it('allows 10 sign-ins a minute from one address', async () => {
    const address = '198.51.100.3';
    for (let i = 0; i < 10; i++) await signIn('cashier', address);
    await h
      .post('/demo/sign-in', { role: 'cashier' })
      .set('X-Forwarded-For', address)
      .expect(429);
  });

  // Last, because the account stays.
  it('refuses to start with real accounts in the database', async () => {
    await h.staff('Admin');
    await expect(data.onApplicationBootstrap()).rejects.toThrow(
      'a database of its own',
    );
  });
});
