import { validateEnv } from './env.validation';

const valid = {
  DATABASE_URL: 'postgresql://u:p@localhost/db',
  REDIS_URL: 'redis://localhost',
  JWT_SECRET: 'x'.repeat(32),
  PGCRYPTO_KEY: 'y'.repeat(32),
  WEB_ORIGIN: 'http://localhost:3000',
  MPESA_MODE: 'simulate',
};

describe('validateEnv', () => {
  it('accepts a complete config', () =>
    expect(validateEnv(valid).JWT_SECRET).toHaveLength(32));

  it.each([
    'DATABASE_URL',
    'REDIS_URL',
    'JWT_SECRET',
    'PGCRYPTO_KEY',
    'WEB_ORIGIN',
    'MPESA_MODE',
  ])('requires %s', (key) =>
    expect(() => validateEnv({ ...valid, [key]: undefined })).toThrow(key),
  );

  it('treats a blank value as missing', () =>
    expect(() => validateEnv({ ...valid, JWT_SECRET: '  ' })).toThrow(
      'JWT_SECRET',
    ));

  it.each([
    ['JWT_SECRET', 'your_long_random_jwt_secret_here'],
    ['PGCRYPTO_KEY', 'your_long_random_pgcrypto_key_here'],
  ])('rejects the published placeholder for %s', (key, value) =>
    expect(() => validateEnv({ ...valid, [key]: value })).toThrow(key),
  );

  it('rejects a secret shorter than 32 characters', () =>
    expect(() => validateEnv({ ...valid, JWT_SECRET: 'short' })).toThrow(
      'JWT_SECRET',
    ));

  it('never repeats the rejected value', () => {
    expect.assertions(1);
    try {
      validateEnv({ ...valid, JWT_SECRET: 'hunter2' });
    } catch (err) {
      expect((err as Error).message).not.toContain('hunter2');
    }
  });

  it('requires Daraja keys in daraja mode', () =>
    expect(() => validateEnv({ ...valid, MPESA_MODE: 'daraja' })).toThrow(
      'MPESA_CONSUMER_KEY',
    ));

  it('rejects an unknown M-Pesa mode', () =>
    expect(() => validateEnv({ ...valid, MPESA_MODE: 'true' })).toThrow(
      'MPESA_MODE',
    ));

  it('requires a gateway key to send live SMS', () =>
    expect(() => validateEnv({ ...valid, SMS_MODE: 'live' })).toThrow(
      'KENYASMS_API_KEY',
    ));

  it('uses the local inbox outside production only', () => {
    expect(validateEnv(valid).SMTP_URL).toBe('smtp://localhost:1025');
    expect(() => validateEnv({ ...valid, NODE_ENV: 'production' })).toThrow(
      'SMTP_URL',
    );
  });

  it('shows the API docs in production only when asked', () => {
    const production = {
      ...valid,
      NODE_ENV: 'production',
      SMTP_URL: 'smtp://mail',
    };
    expect(validateEnv(valid).API_DOCS).toBe(true);
    expect(validateEnv(production).API_DOCS).toBe(false);
    expect(validateEnv({ ...production, API_DOCS: 'true' }).API_DOCS).toBe(
      true,
    );
    expect(validateEnv({ ...valid, API_DOCS: 'false' }).API_DOCS).toBe(false);
    expect(() => validateEnv({ ...valid, API_DOCS: 'yes' })).toThrow(
      'API_DOCS',
    );
  });

  it('trusts no proxy unless TRUSTED_PROXIES says how many', () => {
    expect(validateEnv(valid).TRUSTED_PROXIES).toBe(0);
    expect(validateEnv({ ...valid, TRUSTED_PROXIES: '' }).TRUSTED_PROXIES).toBe(
      0,
    );
    expect(
      validateEnv({ ...valid, TRUSTED_PROXIES: '2' }).TRUSTED_PROXIES,
    ).toBe(2);
    for (const value of ['true', '-1', '1.5', '1e1', '11', '10.0.0.1']) {
      expect(() => validateEnv({ ...valid, TRUSTED_PROXIES: value })).toThrow(
        'TRUSTED_PROXIES must be a whole number from 0 to 10',
      );
    }
  });

  describe('demo mode', () => {
    const demo = { ...valid, DEMO_MODE: 'true' };

    it('is off by default and takes only true or false', () => {
      expect(validateEnv(valid).DEMO_MODE).toBe(false);
      expect(validateEnv(demo).DEMO_MODE).toBe(true);
      expect(() => validateEnv({ ...valid, DEMO_MODE: '1' })).toThrow(
        'DEMO_MODE',
      );
    });

    it('needs no mail server in production', () =>
      expect(validateEnv({ ...demo, NODE_ENV: 'production' }).DEMO_MODE).toBe(
        true,
      ));

    it('refuses real M-Pesa', () =>
      expect(() => validateEnv({ ...demo, MPESA_MODE: 'daraja' })).toThrow(
        'DEMO_MODE needs MPESA_MODE=simulate',
      ));

    it('refuses live SMS', () =>
      expect(() => validateEnv({ ...demo, SMS_MODE: 'live' })).toThrow(
        'DEMO_MODE needs SMS_MODE=simulate',
      ));

    it.each(['smtp.example.com', '203.0.113.5', 'mail.internal.example.com'])(
      'refuses the mail server %s',
      (host) =>
        expect(() =>
          validateEnv({ ...demo, SMTP_URL: `smtp://user:pass@${host}:587` }),
        ).toThrow('DEMO_MODE cannot use an outside mail server'),
    );

    it.each(['localhost', '127.0.0.1', 'mail', 'mail.railway.internal'])(
      'accepts the mail server %s',
      (host) =>
        expect(
          validateEnv({ ...demo, SMTP_URL: `smtp://${host}:1025` }).DEMO_MODE,
        ).toBe(true),
    );
  });

  it('takes an optional SENTRY_DSN', () => {
    expect(validateEnv(valid).SENTRY_DSN).toBeUndefined();
    expect(() => validateEnv({ ...valid, SENTRY_DSN: 'on' })).toThrow(
      'SENTRY_DSN',
    );
  });

  it('reduces WEB_ORIGIN to an origin', () =>
    expect(
      validateEnv({ ...valid, WEB_ORIGIN: 'https://cafeq.test/' }).WEB_ORIGIN,
    ).toBe('https://cafeq.test'));
});
