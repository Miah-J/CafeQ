import { toProviderState } from './daraja.provider';

describe('toProviderState', () => {
  it.each([{ ResultCode: '0' }, { ResultCode: 0 }])('treats %p as paid', (r) =>
    expect(toProviderState(r)).toEqual({ state: 'PAID' }),
  );

  it('treats a cancelled prompt as failed', () =>
    expect(
      toProviderState({
        ResultCode: '1032',
        ResultDesc: 'Request cancelled by user',
      }),
    ).toEqual({ state: 'FAILED', reason: 'Request cancelled by user' }));

  // Number('') is 0, so a missing code must never be read as success.
  it.each([
    {},
    { ResultCode: '' },
    { ResultCode: null },
    {
      errorCode: '500.001.1001',
      errorMessage: 'The transaction is being processed',
    },
    {
      ResultCode: '4999',
      ResultDesc: 'The transaction is still under processing',
    },
  ])('keeps %p pending', (r) =>
    expect(toProviderState(r)).toEqual({ state: 'PENDING' }),
  );
});
