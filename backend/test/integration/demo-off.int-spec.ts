import { SchedulerRegistry } from '@nestjs/schedule';
import { DemoDataService } from '../../src/demo/demo-data.service';
import { END_OF_DAY_REFUNDS } from '../../src/refund/refund.service';
import { Harness, startHarness } from './harness';

describe('without demo mode', () => {
  let h: Harness;

  beforeAll(async () => {
    h = await startHarness();
  });
  afterAll(() => h?.stop());

  it.each(['student', 'cashier', 'kitchen', 'counter', 'admin'])(
    'has no demo sign-in for %s',
    (role) => h.post('/demo/sign-in', { role }).expect(404),
  );

  it('has no demo accounts, sample data or jobs', async () => {
    expect(() => h.app.get(DemoDataService, { strict: false })).toThrow();
    expect(await h.db.query('SELECT 1 FROM users LIMIT 1')).toEqual([]);
    const scheduler = h.app.get(SchedulerRegistry, { strict: false });
    expect([...scheduler.getCronJobs().keys()]).toContain(END_OF_DAY_REFUNDS);
  });

  it('keeps sign-in with a password open', () =>
    h
      .post('/auth/login', { email: 'nobody@strathmore.edu', password: 'x' })
      .expect(401));
});
