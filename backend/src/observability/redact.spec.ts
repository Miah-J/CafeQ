import { callbackKeyOf } from '../payments/callback-key';
import { redact, redactText } from './redact';

const ORDER_ID = '3f0c9a52-7d1e-4b8a-9c55-254712345678';

describe('redactText', () => {
  it.each([
    ['an email', 'No user jane.doe@strathmore.edu', 'jane.doe'],
    ['a local phone number', 'Could not text 0712345678', '0712345678'],
    ['a phone number with a plus', 'to +254712345678 failed', '712345678'],
    ['a phone number with spaces', 'to 0712 345 678 failed', '345'],
    ['a JSON phone number', '{"PhoneNumber":254712345678}', '712345678'],
    ['a bearer token', 'Authorization: Bearer abc.def', 'abc.def'],
    ['a basic token', 'sent Basic a2V5OnNlY3JldA==', 'a2V5'],
    ['a JWT', 'bad token eyJhbGci.eyJzdWIi.c2ln', 'eyJzdWIi'],
    ['a password', '{"password":"hunter2 with spaces"}', 'hunter2'],
    ['a reset token', 'GET /reset-password?token=abc123', 'abc123'],
    ['a one-time code', 'Your CafeQ verification code is 482913.', '482913'],
    ['a code by name', 'emailOtp=482913', '482913'],
    ['a database password', 'postgresql://app:pw@db/cafeq', 'app:pw'],
  ])('hides %s', (_, text, secret) => {
    expect(redactText(text)).not.toContain(secret);
    expect(redactText(text)).toContain('[redacted]');
  });

  it.each(['/payments/mpesa/callback/', '/Payments/MPESA/Callback/'])(
    'hides the callback key in %s',
    (path) => {
      const key = callbackKeyOf(ORDER_ID, 'secret');
      expect(redactText(`POST ${path}${key}?a=1 failed`)).toBe(
        `POST ${path}[redacted]?a=1 failed`,
      );
    },
  );

  it('hides the phone number inside an M-Pesa checkout id', () =>
    expect(redactText('payment "ws_CO_03082026145633894708374149"')).toBe(
      'payment "ws_CO_03082026145633894[redacted]"',
    ));

  it('hides the values of secret settings', () => {
    process.env.MPESA_PASSKEY = 'bfb279f9aa9bdbcf';
    try {
      expect(redactText('sent bfb279f9aa9bdbcf')).toBe('sent [redacted]');
    } finally {
      delete process.env.MPESA_PASSKEY;
    }
  });

  it.each([
    `Could not expire order ${ORDER_ID}: deadlock detected`,
    'STK push failed: status 500, code 500.001.1001',
    'Expired 12 unpaid orders',
    'ws_CO_191220191020363925',
  ])('keeps %s', (text) => expect(redactText(text)).toBe(text));
});

describe('redact', () => {
  it('hides personal fields at any depth', () => {
    const body = {
      orderId: ORDER_ID,
      user: { fullName: 'Jane Doe', phone_number: '07', email: 'x' },
      headers: { authorization: 'abc', cookie: 'sid=1' },
      list: [{ emailOtp: '1' }],
    };
    expect(redact(body)).toEqual({
      orderId: ORDER_ID,
      user: {
        fullName: '[redacted]',
        phone_number: '[redacted]',
        email: '[redacted]',
      },
      headers: { authorization: '[redacted]', cookie: '[redacted]' },
      list: [{ emailOtp: '[redacted]' }],
    });
  });

  it('survives an object that contains itself', () => {
    const loop: Record<string, unknown> = { status: 'ok' };
    loop.self = loop;
    expect(() => JSON.stringify(redact(loop))).not.toThrow();
  });

  it('leaves out the query and parameters of a database error', () => {
    const error = Object.assign(new Error('duplicate key'), {
      query: 'SELECT pgp_sym_encrypt($1, $2)',
      parameters: ['Jane Doe', 'the-encryption-key'],
      detail: 'Key (email)=(jane@strathmore.edu) already exists.',
    });
    const text = JSON.stringify(redact({ error }));
    expect(text).toContain('duplicate key');
    expect(text).not.toMatch(/Jane|encryption-key|strathmore/);
  });
});
