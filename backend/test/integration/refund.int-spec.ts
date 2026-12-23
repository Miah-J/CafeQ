import { SchedulerRegistry } from '@nestjs/schedule';
import { SettlementService } from '../../src/payments/settlement.service';
import { WalletService } from '../../src/payments/wallet.service';
import { RefundService } from '../../src/refund/refund.service';
import { Account, Harness, startHarness } from './harness';

describe('refunds', () => {
  let h: Harness;
  let refunds: RefundService;

  beforeAll(async () => {
    h = await startHarness();
    refunds = h.app.get(RefundService);
  });
  afterAll(() => h?.stop());
  beforeEach(() => h.reset());

  const one = async <T>(sql: string, id: string): Promise<T | undefined> =>
    (await h.db.query<T[]>(sql, [id]))[0];
  const balanceOf = async (s: Account) =>
    Number(
      (
        await one<{ balance: string }>(
          'SELECT balance FROM wallets WHERE user_id = $1',
          s.id,
        )
      )?.balance ?? 0,
    );
  const pointsOf = async (s: Account) =>
    (
      await one<{ points: number }>(
        `SELECT points_balance AS points FROM loyalty_accounts
         WHERE student_id = $1`,
        s.id,
      )
    )?.points ?? 0;
  const statusOf = async (id: string) =>
    (
      await one<{ status: string }>(
        'SELECT status FROM orders WHERE id = $1',
        id,
      )
    )?.status;

  /** Orders one of each dish, and pays from the wallet unless told not to. */
  const place = async (
    s: Account,
    prices: number[],
    { points = 0, pay = true } = {},
  ) => {
    const items: Array<{ dishId: string; quantity: number }> = [];
    for (const price of prices) {
      const dish = await h.dish({ price, portions: 20 });
      items.push({ dishId: dish.id, quantity: 1 });
    }
    const res = await h
      .post('/orders', { items, pointsToRedeem: points }, s.token)
      .expect(201);
    const order = res.body as {
      id: string;
      items: Array<{ id: string; dishId: string }>;
    };
    if (pay) {
      await h
        .post(
          '/payments/pay',
          { orderId: order.id, method: 'WALLET', useWallet: true },
          s.token,
        )
        .expect(201);
    }
    const itemIds = items.map(
      ({ dishId }) => order.items.find((i) => i.dishId === dishId)!.id,
    );
    return { id: order.id, itemIds };
  };
  const collect = async (itemId: string) => {
    const staff = await h.staff('ServingStaff');
    return h.post(`/collection/collect/${itemId}`, {}, staff.token);
  };

  it('does not credit an abandoned order', async () => {
    const s = await h.student();
    const order = await place(s, [250], { pay: false });
    await refunds.processUncollectedRefunds();
    expect(await balanceOf(s)).toBe(0);
    const admin = await h.staff('Admin');
    await h.post(`/refund/order/${order.id}`, {}, admin.token).expect(400);
    expect(await balanceOf(s)).toBe(0);
  });

  it('refunds what was paid and returns the points', async () => {
    const s = await h.student({ balance: 1000, points: 90 });
    const order = await place(s, [300], { points: 90 });
    expect(await balanceOf(s)).toBe(790);
    await refunds.processUncollectedRefunds();
    expect(await balanceOf(s)).toBe(1000);
    expect(await pointsOf(s)).toBe(90);
    expect(await statusOf(order.id)).toBe('REFUNDED');
  });

  it('refunds once when the job runs twice at the same time', async () => {
    const s = await h.student({ balance: 250 });
    await place(s, [250]);
    await Promise.all([
      refunds.processUncollectedRefunds(),
      refunds.processUncollectedRefunds(),
    ]);
    expect(await balanceOf(s)).toBe(250);
  });

  it('refunds only the part that was not collected', async () => {
    const s = await h.student({ balance: 210, points: 90 });
    const order = await place(s, [100, 200], { points: 90 });
    expect((await collect(order.itemIds[1])).status).toBe(201);
    await refunds.processUncollectedRefunds();
    expect(await balanceOf(s)).toBe(70);
    // 30 redeemed points returned, 14 earned on the 140 that was spent.
    expect(await pointsOf(s)).toBe(44);
    expect(await statusOf(order.id)).toBe('PARTIALLY_REFUNDED');
  });

  it('never both collects and refunds an item', async () => {
    const s = await h.student({ balance: 1000 });
    for (let i = 0; i < 8; i++) {
      const before = await balanceOf(s);
      const order = await place(s, [100]);
      const [served] = await Promise.all([
        collect(order.itemIds[0]),
        refunds.processUncollectedRefunds(),
      ]);
      const refunded = (await balanceOf(s)) === before;
      expect(served.status === 201).toBe(!refunded);
    }
  });

  it('refunds an M-Pesa payment to the wallet', async () => {
    const s = await h.student();
    const order = await place(s, [250], { pay: false });
    await h
      .post(
        '/payments/pay',
        { orderId: order.id, method: 'MPESA', useWallet: false },
        s.token,
      )
      .expect(201);
    const payment = await one<{ id: string; checkout_request_id: string }>(
      'SELECT * FROM payments WHERE order_id = $1',
      order.id,
    );
    h.provider.set(payment!.checkout_request_id, { state: 'PAID' });
    await h.app.get(SettlementService).confirm(payment!.id);
    await refunds.processUncollectedRefunds();
    expect(await balanceOf(s)).toBe(250);
  });

  it('records a walk-in refund to be paid at the counter', async () => {
    const cashier = await h.staff('Cashier');
    const dish = await h.dish({ price: 250, portions: 5 });
    await h
      .post(
        '/orders/cashier',
        { paymentMethod: 'CASH', items: [{ dishId: dish.id, quantity: 1 }] },
        cashier.token,
      )
      .expect(201);
    await refunds.processUncollectedRefunds();
    expect(
      await h.db.query(
        `SELECT amount, method, transaction_reference AS reference
         FROM payments WHERE kind = 'REFUND'`,
      ),
    ).toEqual([
      { amount: '250.00', method: 'CASH', reference: 'REFUND_AT_COUNTER' },
    ]);
  });

  it('spends points once when two orders redeem them together', async () => {
    const s = await h.student({ balance: 1000, points: 60 });
    const dish = await h.dish({ price: 300, portions: 5 });
    const order = () =>
      h.post(
        '/orders',
        { items: [{ dishId: dish.id, quantity: 1 }], pointsToRedeem: 60 },
        s.token,
      );
    const res = await Promise.all([order(), order()]);
    expect(res.map((r) => r.status).sort()).toEqual([201, 400]);
    expect(await pointsOf(s)).toBe(0);
  });

  it('runs at the end of the day in Nairobi', () => {
    const jobs = [...h.app.get(SchedulerRegistry).getCronJobs().values()];
    const daily = jobs.find((job) => job.cronTime.source === '59 23 * * *');
    expect(daily?.cronTime.timeZone).toBe('Africa/Nairobi');
  });

  it('refunds what staff did not collect of their own order', async () => {
    const cashier = await h.staff('Cashier');
    await h.db.transaction((manager) =>
      h.app.get(WalletService).credit(manager, cashier.id, 500, 'test:staff'),
    );
    const { itemIds } = await place(cashier, [200, 100]);
    const server = await h.staff('ServingStaff');
    await h
      .post(`/collection/collect/${itemIds[0]}`, {}, server.token)
      .expect(201);
    await refunds.processUncollectedRefunds();
    expect(await balanceOf(cashier)).toBe(300);
  });
});
