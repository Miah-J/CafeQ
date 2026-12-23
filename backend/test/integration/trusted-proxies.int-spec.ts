// Set before the app is imported, because it reads its settings then.
process.env.TRUSTED_PROXIES = '1';

import { Harness, startHarness } from './harness';

describe('sign-in limit behind one trusted proxy', () => {
  let h: Harness;

  beforeAll(async () => {
    h = await startHarness();
  });
  afterAll(() => h?.stop());

  const signIn = async (forwardedFor: string) => {
    const { status } = await h
      .post('/auth/login', {
        email: 'nobody@strathmore.edu',
        password: 'wrong',
      })
      .set('X-Forwarded-For', forwardedFor);
    return status;
  };

  it('counts each visitor on their own', async () => {
    const crowd = await Promise.all(
      Array.from({ length: 11 }, (_, i) => signIn(`203.0.113.${i}`)),
    );
    expect(crowd).toEqual(Array(11).fill(401));
  });

  it('believes only the address its own proxy added', async () => {
    const statuses = await Promise.all(
      Array.from({ length: 11 }, (_, i) =>
        signIn(`198.51.100.${i}, 203.0.113.200`),
      ),
    );
    expect(statuses.filter((status) => status === 429)).toHaveLength(1);
  });
});
