import type { DataSource } from 'typeorm';
import type { RedisService } from '../db/redis.service';
import { HealthService } from './health.service';

describe('HealthService', () => {
  const query = jest.fn();
  const ping = jest.fn();
  let health: HealthService;

  beforeEach(() => {
    jest.useFakeTimers();
    query.mockReset().mockResolvedValue([]);
    ping.mockReset().mockResolvedValue('PONG');
    health = new HealthService(
      { query } as unknown as DataSource,
      { getClient: () => ({ ping }) } as unknown as RedisService,
    );
  });
  afterEach(() => jest.useRealTimers());

  it('is ready when PostgreSQL and Redis answer', async () =>
    expect(await health.check()).toEqual({ database: 'up', redis: 'up' }));

  it('reports a failure without its reason', async () => {
    query.mockRejectedValue(new Error('connect ECONNREFUSED 10.0.0.5:5432'));
    expect(await health.check()).toEqual({ database: 'down', redis: 'up' });
  });

  it('stops waiting for a dependency that hangs', async () => {
    ping.mockReturnValue(new Promise(() => {}));
    const result = health.check();
    await jest.advanceTimersByTimeAsync(2000);
    expect(await result).toEqual({ database: 'up', redis: 'down' });
  });

  it('does not pile up checks while one is hanging', async () => {
    query.mockReturnValue(new Promise(() => {}));
    for (let i = 0; i < 3; i++) {
      const result = health.check();
      await jest.advanceTimersByTimeAsync(2000);
      await result;
    }
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('recovers when the dependency answers again', async () => {
    query.mockRejectedValueOnce(new Error('down'));
    expect((await health.check()).database).toBe('down');
    expect((await health.check()).database).toBe('up');
  });
});
