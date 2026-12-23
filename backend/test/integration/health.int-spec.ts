import { Harness, startHarness } from './harness';

describe('health', () => {
  let h: Harness;

  beforeAll(async () => {
    h = await startHarness();
  });
  afterAll(() => h?.stop());
  afterEach(() => jest.restoreAllMocks());

  it('says that the process is up', async () => {
    const res = await h.get('/health/live').expect(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('has no placeholder page at the root', async () => {
    await h.get('/').expect(404);
  });

  it('is ready with PostgreSQL and Redis', async () => {
    const res = await h.get('/health/ready').expect(200);
    expect(res.body).toEqual({
      status: 'ok',
      checks: { database: 'up', redis: 'up' },
    });
  });

  it('answers 503 without details when Redis is down', async () => {
    jest
      .spyOn(h.redis, 'ping')
      .mockRejectedValue(new Error('connect ECONNREFUSED 10.0.0.5:6379'));
    const res = await h.get('/health/ready').expect(503);
    expect(res.body).toEqual({
      status: 'unavailable',
      checks: { database: 'up', redis: 'down' },
    });
    await h.get('/health/live').expect(200);
  });
});
