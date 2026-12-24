import { Harness, startHarness } from './harness';

/** Signs in with a wrong password, as a visitor with this X-Forwarded-For. */
const signIn = (h: Harness, forwardedFor: string) =>
  h
    .post('/auth/login', { email: 'nobody@strathmore.edu', password: 'wrong' })
    .set('X-Forwarded-For', forwardedFor)
    .then(({ status }) => status);

const attempts = (h: Harness, addressOf: (i: number) => string) =>
  Promise.all(Array.from({ length: 11 }, (_, i) => signIn(h, addressOf(i))));

const blocked = (statuses: number[]) =>
  statuses.filter((status) => status === 429).length;

describe('sign-in limit', () => {
  let h: Harness;

  beforeAll(async () => {
    h = await startHarness();
  });
  afterAll(() => h?.stop());

  it('ignores a forged X-Forwarded-For', async () => {
    expect(blocked(await attempts(h, (i) => `203.0.113.${i}`))).toBe(1);
  });
});
