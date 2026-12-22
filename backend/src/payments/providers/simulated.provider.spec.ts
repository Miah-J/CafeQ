import { SimulatedProvider } from './simulated.provider';

describe('SimulatedProvider', () => {
  const provider = new SimulatedProvider();

  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('approves a payment 3 seconds after it starts', async () => {
    const { checkoutRequestId } = await provider.initiate();
    jest.advanceTimersByTime(2999);
    expect(await provider.query(checkoutRequestId)).toEqual({
      state: 'PENDING',
    });
    jest.advanceTimersByTime(1);
    expect(await provider.query(checkoutRequestId)).toEqual({ state: 'PAID' });
  });

  it('does not approve an id it did not issue', async () => {
    expect(await provider.query('ws_CO_1912')).toMatchObject({
      state: 'FAILED',
    });
  });
});
