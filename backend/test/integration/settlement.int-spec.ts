import { MenusService } from '../../src/menus/menus.service';
import { SettlementService } from '../../src/payments/settlement.service';
import { Account, Harness, startHarness } from './harness';

interface PaymentRow {
  id: string;
  status: string;
  checkout_request_id: string;
  receipt_number: string | null;
  failure_reason: string | null;
}

const successBody = (checkoutId: string, receipt = 'SLK4H7R2QX') => ({
  Body: {
    stkCallback: {
      CheckoutRequestID: checkoutId,
      ResultCode: 0,
      ResultDesc: 'The service request is processed successfully.',
      CallbackMetadata: {
        Item: [{ Name: 'MpesaReceiptNumber', Value: receipt }],
      },
    },
  },
});

describe('settling payments', () => {
  let h: Harness;
  let settlement: SettlementService;
  let alice: Account;

  beforeAll(async () => {
    h = await startHarness();
    settlement = h.app.get(SettlementService);
  });
  afterAll(() => h?.stop());
  beforeEach(async () => {
    await h.reset();
    alice = await h.student();
  });

  const topUp = (amount: number) =>
    h.post('/payments/wallet/topup', { amount }, alice.token);
  const latest = async (): Promise<PaymentRow> => {
    const rows = await h.db.query<PaymentRow[]>(
      'SELECT * FROM payments ORDER BY created_at DESC LIMIT 1',
    );
    return rows[0];
  };
  const balance = async () => {
    const res = await h.get('/payments/wallet/balance', alice.token);
    return (res.body as { balance: number }).balance;
  };

  it('ignores a forged success callback', async () => {
    await topUp(100).expect(201);
    const payment = await latest();
    h.provider.set(payment.checkout_request_id, { state: 'PENDING' });
    await h
      .post(
        '/payments/mpesa/callback',
        successBody(payment.checkout_request_id),
      )
      .expect(200);
    expect((await latest()).status).toBe('PENDING');
    expect(await balance()).toBe(0);
  });

  it('settles a genuine callback and keeps its receipt', async () => {
    await topUp(100).expect(201);
    const { checkout_request_id: id } = await latest();
    h.provider.set(id, { state: 'PAID' });
    await h.post('/payments/mpesa/callback', successBody(id)).expect(200);
    expect(await latest()).toMatchObject({
      status: 'COMPLETED',
      receipt_number: 'SLK4H7R2QX',
    });
    expect(await balance()).toBe(100);
  });

  it('has no mock callback route', async () => {
    await h.post('/payments/mock-callback', {}).expect(404);
  });

  it('accepts a malformed callback without failing', async () => {
    await h.post('/payments/mpesa/callback', {}).expect(200);
    await h
      .post('/payments/mpesa/callback', { Body: { stkCallback: {} } })
      .expect(200);
  });

  it('never sends the checkout id to the client', async () => {
    const created = await topUp(100).expect(201);
    const { id, checkout_request_id: checkoutId } = await latest();
    const others = await Promise.all([
      h.get(`/payments/status/payment/${id}`, alice.token).expect(200),
      h.get('/payments/history', alice.token).expect(200),
    ]);
    expect(checkoutId).toContain('ws_CO');
    for (const res of [created, ...others]) {
      expect(JSON.stringify(res.body)).not.toContain('ws_CO');
    }
  });

  it('credits one top-up when ten confirmations race', async () => {
    await topUp(100).expect(201);
    const payment = await latest();
    h.provider.set(payment.checkout_request_id, { state: 'PAID' });
    await Promise.all(
      Array.from({ length: 10 }, () => settlement.confirm(payment.id)),
    );
    expect(await balance()).toBe(100);
  });

  it('settles a payment whose callback never arrived', async () => {
    await topUp(100).expect(201);
    h.provider.set((await latest()).checkout_request_id, { state: 'PAID' });
    await settlement.confirmPending();
    expect((await latest()).status).toBe('COMPLETED');
  });

  it('asks less often about a payment that stays unclear for days', async () => {
    await topUp(100).expect(201);
    const { checkout_request_id: id } = await latest();
    const query = jest.spyOn(h.provider, 'query');
    const timesAsked = async (age: string, sinceLastCheck: string) => {
      await h.db.query(
        `UPDATE payments SET created_at = NOW() - $1::interval,
                             updated_at = NOW() - $2::interval`,
        [age, sinceLastCheck],
      );
      query.mockClear();
      await settlement.confirmPending();
      return query.mock.calls.length;
    };
    try {
      expect(await timesAsked('1 hour', '2 minutes')).toBe(1);
      expect(await timesAsked('2 days', '2 minutes')).toBe(0);
      expect(await timesAsked('2 days', '61 minutes')).toBe(1);
    } finally {
      query.mockRestore();
    }
    // It is never given up: the money may still turn out to be paid.
    h.provider.set(id, { state: 'PAID' });
    await h.post('/payments/mpesa/callback', successBody(id)).expect(200);
    expect(await balance()).toBe(100);
  });

  it('records why a payment failed', async () => {
    await topUp(100).expect(201);
    const payment = await latest();
    h.provider.set(payment.checkout_request_id, {
      state: 'FAILED',
      reason: 'Request cancelled by user',
    });
    await settlement.confirm(payment.id);
    expect(await latest()).toMatchObject({
      status: 'FAILED',
      failure_reason: 'Request cancelled by user',
    });
    expect(await balance()).toBe(0);
  });

  it('confirms a paid order once and gives it one collection code', async () => {
    const dish = await h.dish({ price: 250, portions: 5 });
    const order = await h.order(alice.token, dish.id);
    await h
      .post(
        '/payments/pay',
        { orderId: order.id, method: 'MPESA', useWallet: false },
        alice.token,
      )
      .expect(201);
    const payment = await latest();
    h.provider.set(payment.checkout_request_id, { state: 'PAID' });
    await Promise.all([
      settlement.confirm(payment.id),
      settlement.confirm(payment.id),
      h.get(`/payments/status/${order.id}`, alice.token),
    ]);
    const res = await h.get(`/payments/status/${order.id}`, alice.token);
    expect(res.body).toMatchObject({
      status: 'COMPLETED',
      referenceCode: expect.stringMatching(/^[A-Z0-9]{6}$/) as string,
    });
  });

  describe('an order that is already paid', () => {
    const paidOrder = async () => {
      const dish = await h.dish({ price: 250, portions: 5 });
      const order = await h.order(alice.token, dish.id);
      await h
        .post(
          '/payments/pay',
          { orderId: order.id, method: 'MPESA', useWallet: false },
          alice.token,
        )
        .expect(201);
      const { id } = await latest();
      await Promise.all([
        settlement.settle(id, { state: 'PAID' }),
        settlement.settle(id, { state: 'PAID' }),
      ]);
      return id;
    };
    const expectPaidOnce = async () => {
      expect(await balance()).toBe(0);
      expect(await h.db.query('SELECT 1 FROM wallet_entries')).toEqual([]);
      expect(await h.db.query('SELECT kind, status FROM payments')).toEqual([
        { kind: 'ORDER', status: 'COMPLETED' },
      ]);
      expect(await h.db.query('SELECT status FROM orders')).toEqual([
        { status: 'CONFIRMED' },
      ]);
    };

    it('is not credited to the wallet as well', async () => {
      const id = await paidOrder();
      await expectPaidOnce();
      await settlement.settle(id, { state: 'PAID' });
      await expectPaidOnce();
    });

    it('stays paid when a failure is reported later', async () => {
      const id = await paidOrder();
      await settlement.settle(id, { state: 'FAILED', reason: 'Timed out' });
      await expectPaidOnce();
    });
  });

  describe('counter orders', () => {
    const sell = async (body: object) => {
      const cashier = await h.staff('Cashier');
      const dish = await h.dish({ price: 250, portions: 5 });
      const res = await h.post(
        '/orders/cashier',
        { items: [{ dishId: dish.id, quantity: 2 }], ...body },
        cashier.token,
      );
      return { res, dish };
    };

    it('gives a cash order its collection code at once', async () => {
      const { res } = await sell({ paymentMethod: 'CASH' });
      expect(res.body).toMatchObject({
        paymentStatus: 'SUCCESS',
        referenceCode: expect.stringMatching(/^[A-Z0-9]{6}$/) as string,
        order: { status: 'CONFIRMED' },
      });
    });

    it('fails the order when the M-Pesa prompt cannot be sent', async () => {
      h.provider.failNextInitiate();
      const { res, dish } = await sell({
        paymentMethod: 'MPESA',
        studentNumber: alice.studentNumber,
      });
      expect(res.status).toBeGreaterThanOrEqual(500);
      expect(await h.db.query('SELECT status FROM orders')).toEqual([
        { status: 'FAILED' },
      ]);
      const menus = h.app.get(MenusService);
      expect(await menus.reservePortions(dish.id, 5)).toBe(0);
    });
  });

  it('reports a split payment as pending until M-Pesa has paid', async () => {
    const s = await h.student({ balance: 100 });
    const dish = await h.dish({ price: 250, portions: 5 });
    const order = await h.order(s.token, dish.id);
    await h
      .post(
        '/payments/pay',
        { orderId: order.id, method: 'MPESA', useWallet: true },
        s.token,
      )
      .expect(201);
    const status = async () =>
      (await h.get(`/payments/status/${order.id}`, s.token)).body as object;
    expect(await status()).toMatchObject({
      status: 'PENDING',
      orderStatus: 'PENDING',
    });

    const [{ id }] = await h.db.query<Array<{ id: string }>>(
      "SELECT checkout_request_id AS id FROM payments WHERE method = 'MPESA'",
    );
    h.provider.set(id, { state: 'PAID' });
    expect(await status()).toMatchObject({
      status: 'COMPLETED',
      orderStatus: 'CONFIRMED',
      referenceCode: expect.any(String) as string,
    });
  });

  describe('a receipt that arrives after the payment is settled', () => {
    const path = () => `/payments/mpesa/callback/${h.provider.callbackKey}`;
    const settled = async () => {
      await topUp(100).expect(201);
      const { checkout_request_id: id } = await latest();
      h.provider.set(id, { state: 'PAID' });
      await settlement.confirmPending();
      expect(await latest()).toMatchObject({
        status: 'COMPLETED',
        receipt_number: null,
      });
      return id;
    };
    /** Everything a callback could change. */
    const everything = async () => ({
      payments: await h.db.query<object[]>('SELECT * FROM payments'),
      wallets: await h.db.query<object[]>('SELECT * FROM wallets'),
      entries: await h.db.query<object[]>('SELECT * FROM wallet_entries'),
    });

    it('is saved, and nothing else changes', async () => {
      const id = await settled();
      const before = await everything();
      await h.post(path(), successBody(id)).expect(200);
      expect(await everything()).toEqual({
        ...before,
        payments: [{ ...before.payments[0], receipt_number: 'SLK4H7R2QX' }],
      });
    });

    it('never replaces the receipt that is there', async () => {
      const id = await settled();
      await h.post(path(), successBody(id)).expect(200);
      await h.post(path(), successBody(id, 'AAAAAAAAAA')).expect(200);
      expect((await latest()).receipt_number).toBe('SLK4H7R2QX');
    });

    it('is ignored without the secret address of that payment', async () => {
      await topUp(50).expect(201);
      const otherKey = h.provider.callbackKey;
      const id = await settled();
      const before = await everything();
      const { id: paymentId } = await latest();
      for (const key of [
        '',
        `/${otherKey}`,
        `/${paymentId}`,
        `/${paymentId}.${'0'.repeat(64)}`,
      ]) {
        await h
          .post(`/payments/mpesa/callback${key}`, successBody(id))
          .expect(200);
      }
      expect(await everything()).toEqual(before);
    });

    it('is ignored when it is not a receipt number', async () => {
      const id = await settled();
      await h.post(path(), successBody(id, '<b>paid</b>')).expect(200);
      expect((await latest()).receipt_number).toBeNull();
    });

    it('is not kept for a payment that failed', async () => {
      await topUp(100).expect(201);
      const { checkout_request_id: id } = await latest();
      h.provider.set(id, { state: 'FAILED', reason: 'Cancelled' });
      await settlement.confirmPending();
      const before = await everything();
      h.provider.set(id, { state: 'PAID' });
      await h.post(path(), successBody(id)).expect(200);
      expect(await everything()).toEqual(before);
    });
  });

  describe('when the reply to a prompt is lost', () => {
    const payment = async () => {
      const [row] = await h.db.query<PaymentRow[]>('SELECT * FROM payments');
      return row;
    };
    const loseReply = async () => {
      h.provider.loseNextReply();
      await topUp(100).expect(201);
      await settlement.confirmPending();
      expect((await payment()).status).toBe('PENDING');
      h.provider.set('ws_CO_lost', { state: 'PAID' });
    };

    it('finds the payment through its callback address', async () => {
      await loseReply();
      const path = `/payments/mpesa/callback/${h.provider.callbackKey}`;
      await h.post(path, successBody('ws_CO_lost')).expect(200);
      await h.post(path, successBody('ws_CO_lost')).expect(200);
      expect(await payment()).toMatchObject({
        status: 'COMPLETED',
        checkout_request_id: 'ws_CO_lost',
      });
      expect(await balance()).toBe(100);
    });

    it('ignores an address that was not made by us', async () => {
      await loseReply();
      const { id } = await payment();
      for (const key of [id, `${id}.${'0'.repeat(64)}`, 'x']) {
        await h
          .post(`/payments/mpesa/callback/${key}`, successBody('ws_CO_lost'))
          .expect(200);
      }
      expect(await payment()).toMatchObject({
        status: 'PENDING',
        checkout_request_id: null,
      });
    });

    it('gives up after a day', async () => {
      await loseReply();
      await h.db.query(
        "UPDATE payments SET created_at = NOW() - INTERVAL '25 hours'",
      );
      await settlement.confirmPending();
      expect((await payment()).status).toBe('FAILED');
    });
  });
});
