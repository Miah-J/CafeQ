import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DarajaProvider, toProviderState } from './daraja.provider';
import { PaymentRefusedError } from './payment-provider';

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

describe('DarajaProvider.initiate', () => {
  const settings: Record<string, string> = {
    'mpesa.baseUrl': 'https://daraja.test',
    'mpesa.callbackUrl': 'https://cafeq.test/payments/mpesa/callback/',
  };
  const request = {
    phone: '254700000000',
    amount: 100,
    reference: 'TOPUP',
    callbackKey: 'key',
  };
  const reply = (status: number, body: string) =>
    Promise.resolve(new Response(body, { status }));
  const token = () => reply(200, '{"access_token":"t","expires_in":"3599"}');
  let http: jest.SpyInstance;
  let provider: DarajaProvider;

  beforeEach(() => {
    http = jest.spyOn(global, 'fetch').mockImplementationOnce(token);
    provider = new DarajaProvider({
      getOrThrow: (key: string) => settings[key] ?? 'x',
    } as unknown as ConfigService);
    jest.spyOn(Logger.prototype, 'error').mockImplementation();
  });
  afterEach(() => jest.restoreAllMocks());

  it('puts the key in the callback address', async () => {
    http.mockImplementationOnce(() => reply(200, '{"CheckoutRequestID":"c1"}'));
    await provider.initiate(request);
    const [, options] = http.mock.calls[1] as [string, { body: string }];
    expect(JSON.parse(options.body)).toMatchObject({
      CallBackURL: 'https://cafeq.test/payments/mpesa/callback/key',
    });
  });

  it.each([
    [400, '{"errorCode":"400.002.02"}'],
    [500, '{"errorCode":"500.001.1001"}'],
    [200, '{"ResponseCode":"1"}'],
  ])('knows a refusal: %i %s', async (status, body) => {
    http.mockImplementationOnce(() => reply(status, body));
    await expect(provider.initiate(request)).rejects.toThrow(
      PaymentRefusedError,
    );
  });

  it.each([
    ['a timeout', () => Promise.reject(new Error('timed out'))],
    ['a gateway error', () => reply(502, '<html>Bad gateway</html>')],
    ['an unreadable reply', () => reply(200, '{"Checkout')],
  ])('does not call %s a refusal', async (_name, answer) => {
    http.mockImplementationOnce(answer);
    await expect(provider.initiate(request)).rejects.not.toBeInstanceOf(
      PaymentRefusedError,
    );
  });

  it('treats a failed sign-in as a refusal: nothing was sent', async () => {
    http.mockReset().mockRejectedValue(new Error('offline'));
    await expect(provider.initiate(request)).rejects.toThrow(
      PaymentRefusedError,
    );
  });
});
