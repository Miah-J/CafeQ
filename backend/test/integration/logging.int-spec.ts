import { AppLogger } from '../../src/observability/app-logger';
import { EmailService } from '../../src/auth/email.service';
import { MenusService } from '../../src/menus/menus.service';
import { Harness, PASSWORD, startHarness } from './harness';

interface Entry {
  level: string;
  context: string;
  message: string;
  requestId?: string;
  method?: string;
  path?: string;
  status?: number;
  durationMs?: number;
}

describe('request logs', () => {
  let h: Harness;
  let output: string;

  beforeAll(async () => {
    h = await startHarness();
    h.app.useLogger(new AppLogger('production'));
  });
  afterAll(() => h?.stop());
  beforeEach(async () => {
    await h.reset();
    output = '';
    for (const stream of [process.stdout, process.stderr]) {
      jest.spyOn(stream, 'write').mockImplementation((text) => {
        output += String(text);
        return true;
      });
    }
  });
  afterEach(() => jest.restoreAllMocks());

  /** The log line is written just after the response has left. */
  const entries = async (count = 1): Promise<Entry[]> => {
    const read = () =>
      output
        .split('\n')
        .filter((line) => line.startsWith('{'))
        .map((line) => JSON.parse(line) as Entry);
    for (let i = 0; i < 50 && read().length < count; i++) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    return read();
  };

  it('logs each request once with the id it returns', async () => {
    const s = await h.student();
    const id = '3f0c9a52-7d1e-4b8a-9c55-1f0a2b3c4d5e';
    const res = await h.get(`/orders/${id}?note=hello`, s.token).expect(404);
    const [entry, ...rest] = await entries();
    expect(rest).toEqual([]);
    expect(entry).toMatchObject({
      level: 'log',
      context: 'Request',
      method: 'GET',
      path: `/orders/${id}`,
      status: 404,
      requestId: res.headers['x-request-id'],
    });
    expect(entry.requestId).toMatch(/^[\da-f-]{36}$/);
    expect(typeof entry.durationMs).toBe('number');
  });

  it('gives every request its own id and ignores one from outside', async () => {
    const [a, b] = await Promise.all([
      h.get('/menus/active').set('X-Request-Id', '0712345678'),
      h.get('/menus/active').set('X-Request-Id', '0712345678'),
    ]);
    const ids = [a, b].map((res) => res.headers['x-request-id']);
    expect(new Set([...ids, '0712345678']).size).toBe(3);
  });

  it('never logs the callback key', async () => {
    const s = await h.student();
    await h.post('/payments/wallet/topup', { amount: 10 }, s.token).expect(201);
    const key = h.provider.callbackKey;
    const body = { Body: { stkCallback: { CheckoutRequestID: 'ws_CO_1' } } };
    await h.post(`/payments/mpesa/callback/${key}`, body).expect(200);
    await h.post(`/Payments/mpesa/Callback/${key}?x=${key}`, body).expect(200);
    await h.post(`/payments/mpesa/callback/${key}/extra`, body).expect(404);
    await h.get(`/payments/mpesa/callback/${key}`).expect(404);
    const requests = (await entries(7)).filter((e) => e.context === 'Request');
    expect(requests).toHaveLength(5);
    const [paymentId, signature] = key.split('.');
    expect(output).not.toContain(signature);
    expect(output).not.toContain(paymentId);
    expect(output).toContain('/payments/mpesa/callback/');
  });

  it('never logs personal data or secrets', async () => {
    const s = await h.student();
    const cashier = await h.staff('Cashier');
    jest
      .spyOn(h.app.get(EmailService, { strict: false }), 'deliver')
      .mockRejectedValue(new Error(`550 no mailbox ${s.email}`));
    await h.post('/auth/login', { email: s.email, password: PASSWORD });
    await h.post('/auth/login', { email: s.email, password: 'wrong-pass' });
    await h.post('/auth/forgot-password', { email: s.email });
    await h.post('/auth/register/send-otp', {
      email: 'new@strathmore.edu',
      phoneNumber: '0798765432',
      studentNumber: 'S-1',
    });
    await h.get(`/orders/student/${s.studentNumber}`, cashier.token);
    await h.get('/collection/lookup/ABC123', cashier.token);
    expect((await entries(6)).length).toBeGreaterThanOrEqual(6);
    for (const secret of [
      s.email,
      s.token,
      s.studentNumber!,
      PASSWORD,
      'wrong-pass',
      'new@strathmore.edu',
      '0798765432',
      '712345678',
      'ABC123',
      'Test Student',
      'Bearer',
    ]) {
      expect(output).not.toContain(secret);
    }
  });

  it('logs the cause of a server error under the same id', async () => {
    jest
      .spyOn(h.app.get(MenusService), 'getActiveMenu')
      .mockRejectedValue(new Error('relation missing for jane@strathmore.edu'));
    const res = await h.get('/menus/active').expect(500);
    expect(JSON.stringify(res.body)).not.toContain('relation');
    const logged = await entries(2);
    expect(logged.map((entry) => entry.level)).toEqual(['error', 'error']);
    expect(new Set(logged.map((entry) => entry.requestId))).toEqual(
      new Set([res.headers['x-request-id']]),
    );
    expect(output).toContain('relation missing for [redacted]');
  });

  it('keeps quiet about healthy probes', async () => {
    await h.get('/health/live').expect(200);
    await h.get('/health/ready').expect(200);
    await h.get('/menus/active').expect(200);
    const logged = await entries();
    expect(logged.map((entry) => entry.path)).toEqual(['/menus/active']);
  });

  it('lets the web app read the request id', async () => {
    const res = await h
      .get('/menus/active')
      .set('Origin', 'http://localhost:3000');
    expect(res.headers['access-control-expose-headers']).toBe('X-Request-Id');
  });
});
