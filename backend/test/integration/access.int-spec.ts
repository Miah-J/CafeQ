import { randomUUID } from 'crypto';
import { rmSync } from 'fs';
import { basename, join } from 'path';
import request from 'supertest';
import { UPLOADS_DIR } from '../../src/app.setup';
import { Account, Harness, startHarness } from './harness';

describe("access to accounts and other people's data", () => {
  let h: Harness;
  let alice: Account;
  let bob: Account;
  let aliceOrder: { id: string };

  beforeAll(async () => {
    h = await startHarness();
  });
  afterAll(() => h?.stop());

  beforeEach(async () => {
    await h.reset();
    [alice, bob] = await Promise.all([
      h.student({ balance: 500 }),
      h.student({ balance: 500 }),
    ]);
    const dish = await h.dish({ price: 250, portions: 50 });
    aliceOrder = await h.order(alice.token, dish.id);
  });

  it('never returns a password hash', async () => {
    const admin = await h.staff('Admin');
    const me = await h.get('/auth/me', alice.token).expect(200);
    const provisioned = await h
      .post(
        '/auth/provision',
        {
          email: 'new@strathmore.edu',
          password: 'long enough',
          fullName: 'New Cashier',
          role: 'Cashier',
        },
        admin.token,
      )
      .expect(201);
    for (const res of [me, provisioned]) {
      expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|\$2b\$/);
    }
  });

  it('does not hand out reset links', async () => {
    const res = await h.post('/auth/forgot-password', { email: alice.email });
    expect(res.body).toEqual({
      message: 'If the email exists, a reset link has been sent.',
    });
  });

  it('does not hand out the verification email', async () => {
    const res = await h
      .post('/auth/register/send-otp', {
        email: 'carol@strathmore.edu',
        phoneNumber: '0711111111',
        studentNumber: '11111',
      })
      .expect(201);
    expect(res.body).toEqual({ success: true });
  });

  it("hides another student's order and payment", async () => {
    await h
      .post(
        '/payments/pay',
        { orderId: aliceOrder.id, method: 'WALLET', useWallet: true },
        alice.token,
      )
      .expect(201);
    const [payment] = await h.db.query<Array<{ id: string }>>(
      'SELECT id FROM payments WHERE order_id = $1',
      [aliceOrder.id],
    );
    const paths = [
      `/orders/${aliceOrder.id}`,
      `/payments/status/${aliceOrder.id}`,
      `/payments/status/payment/${payment.id}`,
    ];
    for (const path of paths) {
      expect((await h.get(path, alice.token)).status).toBe(200);
      expect((await h.get(path, bob.token)).status).toBe(404);
    }
  });

  it("answers the same for a missing order as for someone else's", async () => {
    const missing = await h.get(`/orders/${randomUUID()}`, bob.token);
    const foreign = await h.get(`/orders/${aliceOrder.id}`, bob.token);
    expect(foreign.status).toBe(missing.status);
    expect(Object.keys(foreign.body as object)).toEqual(
      Object.keys(missing.body as object),
    );
  });

  it("cannot pay another student's order", async () => {
    for (const path of ['/payments/pay', '/payments/stk-push']) {
      const body =
        path === '/payments/pay'
          ? { orderId: aliceOrder.id, method: 'WALLET', useWallet: true }
          : { orderId: aliceOrder.id };
      expect((await h.post(path, body, bob.token)).status).toBe(404);
    }
  });

  it('lets admins read any order and cashiers only counter orders', async () => {
    const [admin, cashier] = await Promise.all([
      h.staff('Admin'),
      h.staff('Cashier'),
    ]);
    const dish = await h.dish({ price: 100, portions: 5 });
    const placed = await h
      .post(
        '/orders/cashier',
        {
          paymentMethod: 'MPESA',
          studentNumber: alice.studentNumber,
          items: [{ dishId: dish.id, quantity: 1 }],
        },
        cashier.token,
      )
      .expect(201);
    const counterOrder = (placed.body as { order: { id: string } }).order;

    await h.get(`/orders/${aliceOrder.id}`, admin.token).expect(200);
    await h.get(`/orders/${aliceOrder.id}`, cashier.token).expect(404);
    await h.get(`/orders/${counterOrder.id}`, cashier.token).expect(200);
    await h
      .get(`/payments/status/${counterOrder.id}`, cashier.token)
      .expect(200);
  });

  describe('registration codes', () => {
    const details = {
      email: 'dave@strathmore.edu',
      phoneNumber: '0722222222',
      studentNumber: '22222',
    };
    const register = (emailOtp: string, phoneOtp: string) =>
      h.post('/auth/register', {
        ...details,
        password: 'long enough',
        fullName: 'Dave',
        emailOtp,
        phoneOtp,
      });
    const codes = async () => ({
      email: (await h.redis.get(`email-otp:${details.email}`))!,
      phone: (await h.redis.get(`phone-otp:${details.phoneNumber}`))!,
    });

    it('locks an OTP after 5 wrong guesses', async () => {
      await h.post('/auth/register/send-otp', details).expect(201);
      const right = await codes();
      const wrong = right.email === '111111' ? '222222' : '111111';
      for (let i = 0; i < 5; i++) {
        await register(wrong, right.phone).expect(400);
      }
      await register(right.email, right.phone).expect(400);
    });

    it('accepts the right codes', async () => {
      await h.post('/auth/register/send-otp', details).expect(201);
      const right = await codes();
      await register(right.email, right.phone).expect(201);
    });
  });

  it('limits logins to 10 per minute per IP', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) {
      const res = await h.post('/auth/login', {
        email: 'nobody@strathmore.edu',
        password: 'wrong',
      });
      statuses.push(res.status);
    }
    expect(statuses.slice(0, 10)).toEqual(Array(10).fill(401));
    expect(statuses[10]).toBe(429);
  });

  describe('image upload', () => {
    const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
    const upload = async (content: Buffer, filename: string) => {
      const admin = await h.staff('Admin');
      return request(h.app.getHttpServer())
        .post('/menus/upload-image')
        .set('Authorization', `Bearer ${admin.token}`)
        .attach('image', content, { filename, contentType: 'image/png' });
    };

    it.each(['page.html', 'page.png'])(
      'rejects a non-image upload named %s',
      async (filename) => {
        const res = await upload(
          Buffer.from('<script>alert(1)</script>'),
          filename,
        );
        expect(res.status).toBe(400);
      },
    );

    it('rejects an image over 5 MB', async () => {
      const large = Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]);
      expect((await upload(large, 'large.png')).status).toBe(413);
    });

    it('names a stored image by its content', async () => {
      const res = await upload(PNG, 'photo.html').then((r) => r.body as object);
      const { imageUrl } = res as { imageUrl: string };
      const { pathname } = new URL(imageUrl);
      try {
        expect(pathname).toMatch(/^\/uploads\/[\w-]+\.png$/);
        const image = await h.get(pathname).expect(200);
        expect(image.headers['content-type']).toBe('image/png');
      } finally {
        rmSync(join(UPLOADS_DIR, basename(pathname)), { force: true });
      }
    });
  });

  it('does not log query parameters, which include the encryption key', () => {
    expect(h.db.options.logging).toBe(false);
  });

  it('allows the web app and no other origin', async () => {
    const res = await h
      .get('/menus/active')
      .set('Origin', 'https://evil.example');
    expect(res.headers['access-control-allow-origin']).not.toBe('*');
    expect(res.headers['access-control-allow-origin']).not.toBe(
      'https://evil.example',
    );
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });
});
