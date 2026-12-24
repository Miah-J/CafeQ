import { createTransport } from '@sentry/node';
import { MenusService } from '../../src/menus/menus.service';
import {
  flushErrors,
  startErrorTracking,
} from '../../src/observability/error-tracking';
import { Harness, startHarness } from './harness';

describe('error tracking', () => {
  let h: Harness;
  const sent: string[] = [];

  beforeAll(async () => {
    startErrorTracking({
      dsn: 'https://key@errors.cafeq.test/1',
      environment: 'test',
      transport: (options) =>
        createTransport(options, ({ body }) => {
          sent.push(String(body));
          return Promise.resolve({ statusCode: 200 });
        }),
    });
    h = await startHarness();
  });
  afterAll(async () => {
    await h?.stop();
    startErrorTracking({ environment: 'test' });
  });

  it('reports server errors only, without personal data', async () => {
    const s = await h.student();
    await h.get('/orders/not-an-id', s.token).expect(400);
    await h.get('/auth/me').expect(401);
    await h
      .post('/auth/login')
      .type('json')
      .send('{"email": "jane@strathmore.edu", ')
      .expect(400);
    jest
      .spyOn(h.app.get(MenusService), 'getActiveMenu')
      .mockRejectedValue(new Error(`failed for ${s.email}`));
    const res = await h.get('/menus/active?tags=vegan', s.token).expect(500);
    await flushErrors();

    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain('failed for [redacted]');
    expect(sent[0]).toContain('"route":"/menus/active"');
    expect(sent[0]).toContain(res.headers['x-request-id']);
    expect(sent[0]).not.toContain(s.email);
    expect(sent[0]).not.toContain(s.token);
  });
});
