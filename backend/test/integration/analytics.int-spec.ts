import { SettlementService } from '../../src/payments/settlement.service';
import { Account, Harness, startHarness } from './harness';

interface Dashboard {
  kpi: { todayRevenue: number; todayOrders: number };
  overview: Array<{ period: string; orderCount: number; revenue: number }>;
  hourly: Array<{ dayOfWeek: number; hour: number; orderCount: number }>;
  menu: { bottomDishes: Array<{ name: string; quantitySold: number }> };
  payment: { failureReasons: Array<{ name: string; value: number }> };
  fulfillment: { pickupRate: Array<{ name: string; value: number }> };
  behavior: { funnel: Array<{ stage: string; value: number }> };
  inventory: Array<{ date: string; prepared: number; sold: number }>;
}

describe('analytics', () => {
  let h: Harness;
  let admin: Account;

  beforeAll(async () => {
    h = await startHarness();
  });
  afterAll(() => h?.stop());
  beforeEach(async () => {
    await h.reset();
    admin = await h.staff('Admin');
  });

  const dashboard = async () => {
    const range = new URLSearchParams({
      startDate: '2026-01-01T00:00:00Z',
      endDate: '2099-01-01T00:00:00Z',
    });
    const res = await h
      .get(`/analytics/dashboard?${range}`, admin.token)
      .expect(200);
    return res.body as Dashboard;
  };
  const revenue = async () => {
    const res = await h.get('/analytics/revenue', admin.token).expect(200);
    return res.body as {
      totalRevenue: number;
      salesByDish: Array<{ dishName: string; sales: number }>;
    };
  };
  const pay = (s: Account, orderId: string, method = 'WALLET') =>
    h
      .post('/payments/pay', { orderId, method, useWallet: true }, s.token)
      .expect(201);
  const settle = async (orderId: string, state: 'PAID' | 'FAILED') => {
    const [row] = await h.db.query<
      Array<{ id: string; checkout_request_id: string }>
    >(`SELECT * FROM payments WHERE order_id = $1 AND method = 'MPESA'`, [
      orderId,
    ]);
    h.provider.set(
      row.checkout_request_id,
      state === 'PAID'
        ? { state }
        : { state, reason: 'Request cancelled by user' },
    );
    await h.app.get(SettlementService).confirm(row.id);
  };
  const paidOrder = async (quantity = 1) => {
    const s = await h.student({ balance: 1000 });
    const dish = await h.dish({ price: 250, portions: 50 });
    const order = await h.order(s.token, dish.id, quantity);
    await pay(s, order.id);
    return { s, dish, order };
  };
  const collect = async (orderId: string) => {
    const server = await h.staff('ServingStaff');
    const items = await h.db.query<Array<{ id: string }>>(
      'SELECT id FROM order_items WHERE order_id = $1',
      [orderId],
    );
    for (const { id } of items) {
      await h.post(`/collection/collect/${id}`, {}, server.token).expect(201);
    }
  };

  it('counts a topped-up lunch once', async () => {
    const s = await h.student();
    await h
      .post('/payments/wallet/topup', { amount: 500 }, s.token)
      .expect(201);
    const [topUp] = await h.db.query<
      Array<{ id: string; checkout_request_id: string }>
    >('SELECT * FROM payments');
    h.provider.set(topUp.checkout_request_id, { state: 'PAID' });
    await h.app.get(SettlementService).confirm(topUp.id);
    const dish = await h.dish({ price: 250, portions: 50 });
    const order = await h.order(s.token, dish.id);
    await pay(s, order.id);

    expect((await revenue()).totalRevenue).toBe(250);
    const { kpi, overview } = await dashboard();
    expect(kpi.todayRevenue).toBe(250);
    expect(overview.map((day) => day.revenue)).toEqual([250]);
  });

  it('subtracts refunds', async () => {
    const { order } = await paidOrder();
    await h.post(`/refund/order/${order.id}`, {}, admin.token).expect(201);
    expect(await revenue()).toEqual({ totalRevenue: 0, salesByDish: [] });
    const { kpi, overview } = await dashboard();
    expect(kpi.todayRevenue).toBe(0);
    expect(overview.map((day) => day.revenue)).toEqual([0]);
  });

  it('counts prepared portions once', async () => {
    const s = await h.student({ balance: 1000 });
    const dish = await h.dish({ price: 250, portions: 50 });
    for (let i = 0; i < 3; i++) {
      await pay(s, (await h.order(s.token, dish.id)).id);
    }
    expect((await dashboard()).inventory).toEqual([
      { date: '2026-01-15', prepared: 50, sold: 3 },
    ]);
  });

  it('does not count unpaid orders as sold', async () => {
    const s = await h.student();
    const dish = await h.dish({ price: 250, portions: 50 });
    await h.order(s.token, dish.id);
    const { inventory, menu } = await dashboard();
    expect(inventory[0].sold).toBe(0);
    expect(menu.bottomDishes[0].quantitySold).toBe(0);
  });

  it('counts a split-payment order once', async () => {
    const s = await h.student({ balance: 100 });
    const dish = await h.dish({ price: 250, portions: 50 });
    const order = await h.order(s.token, dish.id);
    await pay(s, order.id, 'MPESA');
    await settle(order.id, 'PAID');

    const { overview } = await dashboard();
    expect(overview).toEqual([
      expect.objectContaining({ orderCount: 1, revenue: 250 }),
    ]);
    const res = await h.get('/analytics/records', admin.token).expect(200);
    expect(res.body).toMatchObject({
      records: [{ paymentMethod: 'MPESA + WALLET' }],
      total: 1,
    });
  });

  it('reports only recorded failure reasons', async () => {
    const dish = await h.dish({ price: 250, portions: 50 });
    for (let i = 0; i < 2; i++) {
      const s = await h.student();
      const order = await h.order(s.token, dish.id);
      await pay(s, order.id, 'MPESA');
      await settle(order.id, 'FAILED');
    }
    expect((await dashboard()).payment.failureReasons).toEqual([
      { name: 'Request cancelled by user', value: 2 },
    ]);

    await h.db.query('UPDATE payments SET failure_reason = NULL');
    expect((await dashboard()).payment.failureReasons).toEqual([
      { name: 'Not recorded', value: 2 },
    ]);
  });

  it('has no estimated funnel stages', async () => {
    const { order, dish } = await paidOrder();
    await collect(order.id);
    const s = await h.student();
    const second = await h.order(s.token, dish.id);
    await pay(s, second.id, 'MPESA');
    await h.order(s.token, dish.id);

    expect((await dashboard()).behavior.funnel).toEqual([
      { stage: 'Orders placed', value: 3 },
      { stage: 'Payment started', value: 2 },
      { stage: 'Paid', value: 1 },
      { stage: 'Collected', value: 1 },
    ]);
  });

  it('does not list failed orders as waiting for pickup', async () => {
    const { s, dish } = await paidOrder();
    const failed = await h.order(s.token, dish.id);
    await h.db.query(`UPDATE orders SET status = 'EXPIRED' WHERE id = $1`, [
      failed.id,
    ]);
    expect((await dashboard()).fulfillment).toEqual({
      pickupRate: [{ name: 'Pending Pickup', value: 1 }],
      waitTimeTrend: [],
    });
  });

  it('groups by the day and hour in Nairobi', async () => {
    const { order } = await paidOrder();
    // 01:30 on Tuesday the 3rd in Nairobi.
    const time = '2026-03-02T22:30:00Z';
    await h.db.query('UPDATE orders SET created_at = $1 WHERE id = $2', [
      time,
      order.id,
    ]);
    await h.db.query('UPDATE payments SET created_at = $1', [time]);
    const { overview, hourly } = await dashboard();
    expect(overview).toEqual([
      { period: '2026-03-02T21:00:00.000Z', orderCount: 1, revenue: 250 },
    ]);
    expect(hourly).toEqual([{ dayOfWeek: 2, hour: 1, orderCount: 1 }]);
  });

  it('writes an EARN row when an order is collected', async () => {
    const { s, order } = await paidOrder();
    await collect(order.id);
    const res = await h.get('/loyalty/history', s.token).expect(200);
    expect(res.body).toEqual([
      expect.objectContaining({
        amount: 25,
        transactionType: 'EARN',
        referenceId: order.id,
      }),
    ]);
  });

  it('raises no low-stock alert after Redis is flushed', async () => {
    await h.dish({ price: 250, portions: 50 });
    await h.redis.flushdb();
    const res = await h.get('/analytics/low-stock', admin.token).expect(200);
    expect(res.body).toEqual({ alerts: [] });
  });

  /** Saves orders that were all placed at the same moment. */
  const addOrders = (count: number) =>
    h.db.query(
      `INSERT INTO orders (total_amount, status, created_at)
       SELECT 100, 'COLLECTED', '2026-03-02T10:00:00Z'
       FROM generate_series(1, $1::int)`,
      [count],
    );
  const records = async (query = '') => {
    const res = await h
      .get(`/analytics/records${query}`, admin.token)
      .expect(200);
    return res.body as {
      records: Array<{ orderId: string }>;
      total: number;
      page: number;
      pageSize: number;
    };
  };

  it('pages through every order once', async () => {
    await addOrders(5);
    const ids: string[] = [];
    for (const page of [1, 2, 3]) {
      const result = await records(`?page=${page}&pageSize=2`);
      expect(result).toMatchObject({ total: 5, page, pageSize: 2 });
      ids.push(...result.records.map(({ orderId }) => orderId));
    }
    expect(ids).toHaveLength(5);
    expect(new Set(ids).size).toBe(5);
    expect(await records('?page=4&pageSize=2')).toMatchObject({
      records: [],
      total: 5,
    });
  });

  it('puts the newest order first', async () => {
    await addOrders(1);
    const { order } = await paidOrder();
    expect((await records()).records[0].orderId).toBe(order.id);
  });

  it('returns 50 orders unless asked, but exports them all', async () => {
    await addOrders(120);
    const result = await records();
    expect(result.records).toHaveLength(50);
    expect(result).toMatchObject({ total: 120, page: 1, pageSize: 50 });

    const range = 'startDate=2026-03-02T00:00:00Z&endDate=2026-03-03T00:00:00Z';
    for (const query of ['', `?${range}`]) {
      const res = await h
        .get(`/analytics/export-csv${query}`, admin.token)
        .expect(200);
      expect(res.text.trim().split('\n')).toHaveLength(121);
    }
  });

  it.each(['page=0', 'page=x', 'page=1.5', 'pageSize=0', 'pageSize=101'])(
    'refuses %s',
    (query) => h.get(`/analytics/records?${query}`, admin.token).expect(400),
  );

  it('exports one line per order without formulas', async () => {
    const { order } = await paidOrder();
    await h.db.query(
      `UPDATE payments SET transaction_reference = '=HYPERLINK("x")'`,
    );
    const res = await h.get('/analytics/export-csv', admin.token).expect(200);
    const lines = res.text.trim().split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain(`"${order.id}"`);
    expect(lines[1]).toContain(`"'=HYPERLINK(""x"")"`);
  });

  it.each([
    [{}],
    [{ name: 'Exams', eventType: 'PARTY' }],
    [{ name: 'Exams', startDate: 'soon' }],
    [{ name: 'Exams', startDate: '2026-02-10', endDate: '2026-02-01' }],
  ])('rejects the academic event %j', async (fields) => {
    const event = {
      name: '',
      eventType: 'EXAM_WEEK',
      startDate: '2026-02-01',
      endDate: '2026-02-10',
      ...fields,
    };
    await h.post('/analytics/academic-events', event, admin.token).expect(400);
  });

  it('saves a valid academic event', async () => {
    const event = {
      name: 'Exams',
      eventType: 'EXAM_WEEK',
      startDate: '2026-02-01',
      endDate: '2026-02-10',
    };
    await h.post('/analytics/academic-events', event, admin.token).expect(201);
    const res = await h
      .get('/analytics/academic-events', admin.token)
      .expect(200);
    expect(res.body).toEqual([expect.objectContaining(event)]);
  });

  it('subtracts refunds saved by earlier versions', async () => {
    const { s, order } = await paidOrder();
    await h.db.query(
      `INSERT INTO payments (order_id, user_id, amount, kind, method, status)
       VALUES ($1, $2, 250, 'REFUND', 'MPESA', 'REFUNDED')`,
      [order.id, s.id],
    );
    expect((await revenue()).totalRevenue).toBe(0);
  });
});
