import { EntityManager } from 'typeorm';
import { SettlementService } from '../../src/payments/settlement.service';
import { WalletService } from '../../src/payments/wallet.service';
import { Account, Harness, startHarness } from './harness';

describe('wallet', () => {
  let h: Harness;
  let settlement: SettlementService;
  let wallet: WalletService;

  beforeAll(async () => {
    h = await startHarness();
    settlement = h.app.get(SettlementService);
    wallet = h.app.get(WalletService);
  });
  afterAll(() => h?.stop());
  beforeEach(() => h.reset());

  const orderFor = async (s: Account) =>
    h.order(s.token, (await h.dish({ price: 250, portions: 50 })).id);
  const pay = (
    s: Account,
    orderId: string,
    how: object = { method: 'WALLET', useWallet: true },
  ) => h.post('/payments/pay', { orderId, ...how }, s.token);
  const split = { method: 'MPESA', useWallet: true };
  const balanceOf = async (id: string): Promise<number> => {
    const rows = await h.db.query<Array<{ balance: string }>>(
      'SELECT balance FROM wallets WHERE user_id = $1',
      [id],
    );
    return Number(rows[0]?.balance ?? 0);
  };
  const pending = async () => {
    const rows = await h.db.query<
      Array<{ id: string; checkout_request_id: string }>
    >("SELECT * FROM payments WHERE status = 'PENDING'");
    return rows[0];
  };
  const inTransaction = (work: (manager: EntityManager) => Promise<void>) =>
    h.db.transaction(work);

  it('debits once when two tabs pay together', async () => {
    const s = await h.student({ balance: 500 });
    const order = await orderFor(s);
    const res = await Promise.all([pay(s, order.id), pay(s, order.id)]);
    expect(res.filter((r) => r.status < 300)).toHaveLength(1);
    expect(await balanceOf(s.id)).toBe(250);
  });

  it('cannot spend one balance on two orders at once', async () => {
    const s = await h.student({ balance: 250 });
    const orders = await Promise.all([orderFor(s), orderFor(s)]);
    const res = await Promise.all(orders.map((o) => pay(s, o.id)));
    expect(res.filter((r) => r.status < 300)).toHaveLength(1);
    expect(await balanceOf(s.id)).toBe(0);
  });

  it('keeps the balance when a split payment cannot start', async () => {
    const s = await h.student({ balance: 100 });
    const order = await orderFor(s);
    h.provider.failNextInitiate();
    const res = await pay(s, order.id, split);
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(await balanceOf(s.id)).toBe(100);
  });

  it('keeps the balance when the rest has no payment method', async () => {
    const s = await h.student({ balance: 100 });
    const order = await orderFor(s);
    await pay(s, order.id).expect(400);
    expect(await balanceOf(s.id)).toBe(100);
  });

  it('returns the wallet part when the M-Pesa part fails', async () => {
    const s = await h.student({ balance: 100 });
    const order = await orderFor(s);
    await pay(s, order.id, split).expect(201);
    expect(await balanceOf(s.id)).toBe(0);
    const payment = await pending();
    h.provider.set(payment.checkout_request_id, {
      state: 'FAILED',
      reason: 'Request cancelled by user',
    });
    await Promise.all([
      settlement.confirm(payment.id),
      settlement.confirm(payment.id),
    ]);
    expect(await balanceOf(s.id)).toBe(100);
  });

  it('does not start a second M-Pesa prompt for the same order', async () => {
    const s = await h.student();
    const order = await orderFor(s);
    const how = { method: 'MPESA', useWallet: false };
    const res = await Promise.all([
      pay(s, order.id, how),
      pay(s, order.id, how),
    ]);
    expect(res.filter((r) => r.status < 300)).toHaveLength(1);
  });

  it('applies a repeated key once', async () => {
    const s = await h.student({ balance: 100 });
    await Promise.all(
      Array.from({ length: 5 }, () =>
        inTransaction((m) => wallet.credit(m, s.id, 10, 'same-credit')),
      ),
    );
    await Promise.all(
      Array.from({ length: 5 }, () =>
        inTransaction((m) => wallet.debit(m, s.id, 30, 'same-debit')),
      ),
    );
    expect(await balanceOf(s.id)).toBe(80);
  });

  it('balance always equals the sum of entries', async () => {
    const s = await h.student({ balance: 200 });
    await Promise.allSettled(
      Array.from({ length: 50 }, (_, i) =>
        inTransaction((m) =>
          i % 2
            ? wallet.credit(m, s.id, 20, `credit-${i}`)
            : wallet.debit(m, s.id, 45, `debit-${i}`),
        ),
      ),
    );
    const [{ total }] = await h.db.query<Array<{ total: string }>>(
      'SELECT SUM(amount) AS total FROM wallet_entries WHERE user_id = $1',
      [s.id],
    );
    const balance = await balanceOf(s.id);
    expect(Number(total)).toBe(balance);
    expect(balance).toBeGreaterThanOrEqual(0);
  });

  it.each([0, -5, 10.5, 'abc', 250001])(
    'rejects a top-up of %p',
    async (amount) => {
      const s = await h.student();
      await h.post('/payments/wallet/topup', { amount }, s.token).expect(400);
    },
  );

  it('rejects an unknown payment method', async () => {
    const s = await h.student({ balance: 500 });
    const order = await orderFor(s);
    await pay(s, order.id, { method: 'FREE', useWallet: false }).expect(400);
    expect(await balanceOf(s.id)).toBe(500);
  });
});
