import { ReservationExpiryService } from '../../src/orders/reservation-expiry.service';
import { MenusService } from '../../src/menus/menus.service';
import { SettlementService } from '../../src/payments/settlement.service';
import { Account, Harness, startHarness } from './harness';

const minutesFromNow = (minutes: number) =>
  new Date(Date.now() + minutes * 60_000);

describe('portion reservations', () => {
  let h: Harness;
  let expiry: ReservationExpiryService;

  beforeAll(async () => {
    h = await startHarness();
    expiry = h.app.get(ReservationExpiryService);
  });
  afterAll(() => h?.stop());
  beforeEach(() => h.reset());

  const menu = async () => {
    const res = await h.get('/menus/active').expect(200);
    return res.body as {
      dishes: Array<{ id: string; liveQuantity: number; isSoldOut: boolean }>;
    };
  };
  const remaining = async (dishId: string) =>
    (await menu()).dishes.find((dish) => dish.id === dishId)!.liveQuantity;
  const statusOf = async (id: string) => {
    const [row] = await h.db.query<Array<{ status: string }>>(
      'SELECT status FROM orders WHERE id = $1',
      [id],
    );
    return row.status;
  };
  const balanceOf = async (s: Account) => {
    const res = await h.get('/payments/wallet/balance', s.token);
    return (res.body as { balance: number }).balance;
  };
  const pay = (s: Account, orderId: string, method: string, useWallet = true) =>
    h
      .post('/payments/pay', { orderId, method, useWallet }, s.token)
      .expect(201);
  const pendingPayment = async (orderId: string) => {
    const [row] = await h.db.query<
      Array<{ id: string; checkout_request_id: string }>
    >(`SELECT * FROM payments WHERE order_id = $1 AND method = 'MPESA'`, [
      orderId,
    ]);
    return row;
  };

  it('sells exactly 50 plates to 300 students', async () => {
    const dish = await h.dish({ price: 250, portions: 50 });
    const students = await Promise.all(
      Array.from({ length: 300 }, () => h.student()),
    );
    const res = await Promise.all(
      students.map((s) =>
        h.post(
          '/orders',
          { items: [{ dishId: dish.id, quantity: 1 }] },
          s.token,
        ),
      ),
    );
    expect(res.filter((r) => r.status === 201)).toHaveLength(50);
    expect(res.filter((r) => r.status === 400)).toHaveLength(250);
    expect(await remaining(dish.id)).toBe(0);
  }, 60_000);

  it('frees portions after 10 unpaid minutes', async () => {
    const s = await h.student();
    const dish = await h.dish({ price: 250, portions: 50 });
    const order = await h.order(s.token, dish.id, 2);
    expect(await expiry.expireStale(minutesFromNow(9))).toBe(0);
    expect(await remaining(dish.id)).toBe(48);
    expect(await expiry.expireStale(minutesFromNow(11))).toBe(1);
    expect(await remaining(dish.id)).toBe(50);
    expect(await statusOf(order.id)).toBe('EXPIRED');
  });

  it('puts a sold-out dish back on sale when an order expires', async () => {
    const s = await h.student();
    const dish = await h.dish({ price: 250, portions: 1 });
    await h.order(s.token, dish.id);
    expect((await menu()).dishes[0].isSoldOut).toBe(true);
    await expiry.expireStale(minutesFromNow(11));
    expect((await menu()).dishes[0].isSoldOut).toBe(false);
  });

  it('does not expire an order while its payment is pending', async () => {
    const s = await h.student();
    const dish = await h.dish({ price: 250, portions: 50 });
    const order = await h.order(s.token, dish.id);
    await pay(s, order.id, 'MPESA');
    expect(await expiry.expireStale(minutesFromNow(11))).toBe(0);
    expect(await statusOf(order.id)).toBe('PENDING');
  });

  it('confirms an order that turns out to be paid', async () => {
    const s = await h.student();
    const dish = await h.dish({ price: 250, portions: 50 });
    const order = await h.order(s.token, dish.id);
    await pay(s, order.id, 'MPESA');
    const payment = await pendingPayment(order.id);
    h.provider.set(payment.checkout_request_id, { state: 'PAID' });
    await expiry.expireStale(minutesFromNow(11));
    expect(await statusOf(order.id)).toBe('CONFIRMED');
    expect(await remaining(dish.id)).toBe(49);
  });

  it('credits the wallet when money arrives after expiry', async () => {
    const s = await h.student();
    const dish = await h.dish({ price: 250, portions: 50 });
    const order = await h.order(s.token, dish.id);
    await pay(s, order.id, 'MPESA');
    expect(await expiry.expireStale(minutesFromNow(31))).toBe(1);

    const payment = await pendingPayment(order.id);
    h.provider.set(payment.checkout_request_id, { state: 'PAID' });
    const settlement = h.app.get(SettlementService);
    await Promise.all([
      settlement.confirm(payment.id),
      settlement.confirm(payment.id),
    ]);
    expect(await statusOf(order.id)).toBe('EXPIRED');
    expect(await balanceOf(s)).toBe(250);
  });

  it('tells the student that the order expired', async () => {
    const s = await h.student();
    const dish = await h.dish({ price: 250, portions: 50 });
    const order = await h.order(s.token, dish.id);
    await pay(s, order.id, 'MPESA');
    await expiry.expireStale(minutesFromNow(31));

    const status = await h.get(`/payments/status/${order.id}`, s.token);
    expect(status.body).toMatchObject({ orderStatus: 'EXPIRED' });
    const again = await h
      .post(
        '/payments/pay',
        { orderId: order.id, method: 'MPESA', useWallet: false },
        s.token,
      )
      .expect(400);
    expect((again.body as { message: string }).message).toBe(
      'Your order expired before it was paid. Please order again.',
    );
  });

  it('returns points and wallet money once on expiry', async () => {
    const s = await h.student({ balance: 100, points: 60 });
    const dish = await h.dish({ price: 300, portions: 50 });
    const res = await h
      .post(
        '/orders',
        { items: [{ dishId: dish.id, quantity: 1 }], pointsToRedeem: 60 },
        s.token,
      )
      .expect(201);
    const { id } = res.body as { id: string };
    await pay(s, id, 'MPESA');
    expect(await balanceOf(s)).toBe(0);
    await Promise.all([
      expiry.expireStale(minutesFromNow(31)),
      expiry.expireStale(minutesFromNow(31)),
    ]);
    expect(await balanceOf(s)).toBe(100);
    const status = await h.get('/loyalty/status', s.token).expect(200);
    expect((status.body as { pointsBalance: number }).pointsBalance).toBe(60);
    expect(await remaining(dish.id)).toBe(50);
  });

  it('rebuilds counters after Redis is flushed', async () => {
    const s = await h.student({ balance: 1000 });
    const dish = await h.dish({ price: 250, portions: 50 });
    for (let i = 0; i < 5; i++) {
      const order = await h.order(s.token, dish.id);
      if (i < 2) await pay(s, order.id, 'WALLET');
    }
    await h.redis.flushdb();
    await h.order(s.token, dish.id);
    expect(await remaining(dish.id)).toBe(44);
    await h.redis.flushdb();
    expect(await remaining(dish.id)).toBe(44);
  });

  it('does not oversell when many requests rebuild at once', async () => {
    const s = await h.student();
    const dish = await h.dish({ price: 250, portions: 5 });
    await h.redis.flushdb();
    const res = await Promise.all(
      Array.from({ length: 20 }, () =>
        h.post(
          '/orders',
          { items: [{ dishId: dish.id, quantity: 1 }] },
          s.token,
        ),
      ),
    );
    expect(res.filter((r) => r.status === 201)).toHaveLength(5);
  });

  it('changes nothing when the menu is read', async () => {
    const dish = await h.dish({ price: 250, portions: 5 });
    await h.db.query('UPDATE dishes SET is_sold_out = true');
    const admin = await h.staff('Admin');
    await h.get('/menus/active').expect(200);
    await h.get('/menus', admin.token).expect(200);
    expect(
      await h.db.query('SELECT is_sold_out FROM dishes WHERE id = $1', [
        dish.id,
      ]),
    ).toEqual([{ is_sold_out: true }]);
  });

  it('gives the portions back when an order cannot be placed', async () => {
    const s = await h.student();
    const dish = await h.dish({ price: 250, portions: 5 });
    await h
      .post(
        '/orders',
        { items: [{ dishId: dish.id, quantity: 2 }], pointsToRedeem: 70 },
        s.token,
      )
      .expect(400);
    expect(await remaining(dish.id)).toBe(5);
  });

  it('does not oversell when Redis comes back with an old count', async () => {
    const s = await h.student();
    const dish = await h.dish({ price: 250, portions: 5 });
    await h.order(s.token, dish.id, 4);
    await h.redis.set(`dish:availability:${dish.id}`, 5);
    await h
      .post('/orders', { items: [{ dishId: dish.id, quantity: 3 }] }, s.token)
      .expect(400);
    expect(await remaining(dish.id)).toBe(1);
  });

  it('keeps reservations made while the quantity is edited', async () => {
    const dish = await h.dish({ price: 250, portions: 50 });
    const menus = h.app.get(MenusService);
    // Held in Redis, not yet saved as an order.
    await menus.reservePortions(dish.id, 4);
    await menus.editDish(dish.id, { preparedQuantity: 55 });
    expect(await remaining(dish.id)).toBe(51);
    await menus.editDish(dish.id, { addedQuantity: 10 });
    expect(await remaining(dish.id)).toBe(61);
  });

  it('puts portions back when the counter is lost before expiry', async () => {
    const s = await h.student();
    const dish = await h.dish({ price: 250, portions: 2 });
    await h.order(s.token, dish.id, 2);
    await h.redis.flushdb();
    await expiry.expireStale(minutesFromNow(11));
    expect(await remaining(dish.id)).toBe(2);
  });

  describe('when a connection is lost while an order is placed', () => {
    const order = (s: Account, dishId: string) =>
      h.post('/orders', { items: [{ dishId, quantity: 2 }] }, s.token);

    it('still takes the order when only the sold-out flags failed', async () => {
      const s = await h.student();
      const dish = await h.dish({ price: 250, portions: 5 });
      let placed: Promise<{ status: number }> | undefined;
      await h.db.transaction(async (manager) => {
        await manager.query('SELECT 1 FROM dishes FOR UPDATE');
        placed = order(s, dish.id).then((res) => res);
        // The first thing that waits for the dish is the update of its flags.
        let cut: object[] = [];
        while (cut.length === 0) {
          await new Promise((resolve) => setTimeout(resolve, 20));
          cut = await h.db.query<object[]>(
            `SELECT pg_terminate_backend(pid) FROM pg_stat_activity
             WHERE datname = current_database() AND wait_event_type = 'Lock'`,
          );
        }
      });
      expect((await placed)?.status).toBe(201);
      expect(await remaining(dish.id)).toBe(3);
    });

    it('counts again when Redis took the portions but its reply was lost', async () => {
      const s = await h.student();
      const dish = await h.dish({ price: 250, portions: 5 });
      const run = h.redis.eval.bind(h.redis) as (
        ...args: unknown[]
      ) => Promise<unknown>;
      const spy = jest
        .spyOn(h.redis, 'eval')
        .mockImplementationOnce(async (...args: unknown[]) => {
          await run(...args);
          throw new Error('Connection is closed.');
        });
      await order(s, dish.id).expect(500);
      spy.mockRestore();
      expect(await remaining(dish.id)).toBe(5);
    });

    /** Drops the connection after the next script is sent, before its reply. */
    const dropDuringNextScript = () => {
      const run = h.redis.eval.bind(h.redis) as (
        ...args: unknown[]
      ) => Promise<unknown>;
      return jest
        .spyOn(h.redis, 'eval')
        .mockImplementationOnce((...args: unknown[]) => {
          const reply = run(...args);
          h.redis.stream.destroy();
          return reply;
        });
    };
    const counter = async (dishId: string) =>
      Number(await h.redis.get(`dish:availability:${dishId}`));

    it('takes the portions once when Redis is asked again', async () => {
      const s = await h.student();
      const dish = await h.dish({ price: 250, portions: 5 });
      await remaining(dish.id);
      const spy = dropDuringNextScript();
      await order(s, dish.id).expect(201);
      spy.mockRestore();
      expect(await counter(dish.id)).toBe(3);
    });

    it('gives the portions back once when Redis is asked again', async () => {
      const dish = await h.dish({ price: 250, portions: 5 });
      const menus = h.app.get(MenusService);
      await remaining(dish.id);
      await menus.reservePortions(dish.id, 2);
      const spy = dropDuringNextScript();
      await menus.releasePortions(dish.id, 2);
      spy.mockRestore();
      expect(await counter(dish.id)).toBe(5);
    });
  });

  describe('a dish staff took off sale', () => {
    const stopped = async () => {
      const s = await h.student();
      const dish = await h.dish({ price: 250, portions: 5 });
      await h.order(s.token, dish.id, 2);
      const menus = h.app.get(MenusService);
      await menus.markDishSoldOut(dish.id);
      return { s, dish, menus };
    };
    const buy = (s: Account, dishId: string) =>
      h.post('/orders', { items: [{ dishId, quantity: 1 }] }, s.token);

    it('stays off sale when an order expires', async () => {
      const { s, dish } = await stopped();
      await expiry.expireStale(minutesFromNow(11));
      expect((await menu()).dishes[0]).toMatchObject({
        liveQuantity: 0,
        isSoldOut: true,
      });
      await buy(s, dish.id).expect(400);
      await h.redis.flushdb();
      await buy(s, dish.id).expect(400);
    });

    it('returns with its portions when staff put it back', async () => {
      const { s, dish, menus } = await stopped();
      await menus.editDish(dish.id, { isSoldOut: false });
      expect(await remaining(dish.id)).toBe(3);
      await buy(s, dish.id).expect(201);
    });

    it('returns with only the portions that staff add', async () => {
      const { s, dish, menus } = await stopped();
      await menus.editDish(dish.id, { addedQuantity: 1 });
      expect(await remaining(dish.id)).toBe(1);
      await h.redis.flushdb();
      expect(await remaining(dish.id)).toBe(1);
      await buy(s, dish.id).expect(201);
      await buy(s, dish.id).expect(400);
    });
  });

  describe('limit on unpaid portions', () => {
    const place = (s: Account, dishId: string, quantity: number) =>
      h.post('/orders', { items: [{ dishId, quantity }] }, s.token);

    it('refuses one order above the limit and keeps no portions', async () => {
      const s = await h.student();
      const dish = await h.dish({ price: 250, portions: 50 });
      const res = await place(s, dish.id, 11).expect(409);
      expect((res.body as { message: string }).message).toBe(
        'You can hold up to 10 unpaid portions at a time. Please order fewer.',
      );
      expect(await remaining(dish.id)).toBe(50);
    });

    it('counts all dishes and all unpaid orders together', async () => {
      const s = await h.student();
      const a = await h.dish({ price: 250, portions: 50 });
      const b = await h.dish({ price: 100, portions: 50 });
      await h.order(s.token, a.id, 6);
      const res = await place(s, b.id, 5).expect(409);
      expect((res.body as { message: string }).message).toBe(
        'You have 6 unpaid portions and can hold up to 10. Pay for them first, or try again in a few minutes.',
      );
      await place(s, b.id, 4).expect(201);
      expect(await remaining(b.id)).toBe(46);
    });

    it('holds when one student sends 30 orders at once', async () => {
      const s = await h.student();
      const dish = await h.dish({ price: 250, portions: 50 });
      const res = await Promise.all(
        Array.from({ length: 30 }, () => place(s, dish.id, 1)),
      );
      expect(res.filter((r) => r.status === 201)).toHaveLength(10);
      expect(res.filter((r) => r.status === 409)).toHaveLength(20);
      expect(await remaining(dish.id)).toBe(40);
    });

    it('forgets orders that were paid or expired', async () => {
      const s = await h.student({ balance: 1000 });
      const dish = await h.dish({ price: 100, portions: 50 });
      const paid = await h.order(s.token, dish.id, 10);
      await pay(s, paid.id, 'WALLET');
      await h.order(s.token, dish.id, 10);
      await place(s, dish.id, 1).expect(409);
      await expiry.expireStale(minutesFromNow(11));
      await place(s, dish.id, 10).expect(201);
    });

    it('does not apply to counter sales', async () => {
      const s = await h.student();
      const cashier = await h.staff('Cashier');
      const dish = await h.dish({ price: 100, portions: 100 });
      const sell = (paymentMethod: string) =>
        h.post(
          '/orders/cashier',
          {
            paymentMethod,
            studentNumber: s.studentNumber,
            items: [{ dishId: dish.id, quantity: 12 }],
          },
          cashier.token,
        );
      await sell('MPESA').expect(201);
      // The open counter sale takes nothing from the student's own limit.
      await place(s, dish.id, 10).expect(201);
      await sell('CASH').expect(201);
      await sell('MPESA').expect(201);
    });
  });
});
