import { Harness, startHarness } from './harness';

describe('loyalty', () => {
  let h: Harness;

  beforeAll(async () => {
    h = await startHarness();
  });
  afterAll(() => h?.stop());
  beforeEach(() => h.reset());

  it('opens one account when the first requests arrive together', async () => {
    const students = await Promise.all(
      Array.from({ length: 10 }, () => h.student()),
    );
    const res = await Promise.all(
      students.flatMap(({ token }) => [
        h.get('/loyalty/status', token),
        h.get('/loyalty/history', token),
        h.get('/loyalty/status', token),
      ]),
    );
    expect(res.map(({ status }) => status)).toEqual(res.map(() => 200));
    expect(res[0].body).toMatchObject({ pointsBalance: 0, status: 'ACTIVE' });
    expect(
      await h.db.query('SELECT COUNT(*)::int AS n FROM loyalty_accounts'),
    ).toEqual([{ n: 10 }]);
  });
});
