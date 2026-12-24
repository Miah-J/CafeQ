import { createHash } from 'crypto';

export interface Env {
  NODE_ENV: string;
  DATABASE_URL: string;
  REDIS_URL: string;
  JWT_SECRET: string;
  PGCRYPTO_KEY: string;
  WEB_ORIGIN: string;
  PUBLIC_API_URL: string;
  MPESA_MODE: 'simulate' | 'daraja';
  MPESA_BASE_URL: string;
  MPESA_CONSUMER_KEY?: string;
  MPESA_CONSUMER_SECRET?: string;
  MPESA_PASSKEY?: string;
  MPESA_SHORTCODE?: string;
  MPESA_CALLBACK_URL?: string;
  SMTP_URL: string;
  SMS_MODE: 'simulate' | 'live';
  KENYASMS_API_KEY?: string;
  SENTRY_DSN?: string;
  API_DOCS: boolean;
  TRUSTED_PROXIES: number;
  DEMO_MODE: boolean;
}

const MIN_SECRET_LENGTH = 32;
const MAX_PROXIES = 10;
const PLACEHOLDER = /^your_|^default|change.?me/i;

// SHA-256 of the database password that older commits published.
const PUBLISHED_DB_PASSWORD =
  '8edbb13ed757f2b93a70eb34af1511b70e43089ada9aafacba1c35a289244b3e';

const DARAJA_KEYS = [
  'MPESA_CONSUMER_KEY',
  'MPESA_CONSUMER_SECRET',
  'MPESA_PASSKEY',
  'MPESA_SHORTCODE',
  'MPESA_CALLBACK_URL',
];

function parseUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

/** This computer, or a name that only a private network can look up. */
function isLocalHost(url: string): boolean {
  const host = parseUrl(url)?.hostname ?? '';
  return (
    /^[a-z0-9_-]+$/i.test(host) ||
    host === '127.0.0.1' ||
    host === '[::1]' ||
    host.endsWith('.internal')
  );
}

/** Refuses to start on missing, placeholder or published settings. */
export function validateEnv(raw: Record<string, unknown>): Env {
  const problems: string[] = [];

  const read = (key: string): string | undefined => {
    const value = raw[key];
    return typeof value === 'string' && value.trim() ? value.trim() : undefined;
  };
  const required = (key: string): string => {
    const value = read(key);
    if (!value) problems.push(`${key} is required`);
    return value ?? '';
  };
  const secret = (key: string): string => {
    const value = required(key);
    if (!value) return value;
    if (PLACEHOLDER.test(value)) {
      problems.push(`${key} is still a placeholder`);
    } else if (value.length < MIN_SECRET_LENGTH) {
      problems.push(
        `${key} must be at least ${MIN_SECRET_LENGTH} characters long`,
      );
    }
    return value;
  };
  const oneOf = <T extends string>(
    key: string,
    allowed: readonly T[],
    fallback?: T,
  ): T => {
    const value = read(key) ?? fallback ?? required(key);
    if (value && !allowed.includes(value as T)) {
      problems.push(`${key} must be one of: ${allowed.join(', ')}`);
    }
    return value as T;
  };

  const nodeEnv = read('NODE_ENV') ?? 'development';

  const databaseUrl = required('DATABASE_URL');
  const parsedDatabaseUrl = parseUrl(databaseUrl);
  if (databaseUrl && !parsedDatabaseUrl) {
    problems.push('DATABASE_URL must be a URL');
  }
  if (
    parsedDatabaseUrl &&
    createHash('sha256').update(parsedDatabaseUrl.password).digest('hex') ===
      PUBLISHED_DB_PASSWORD
  ) {
    problems.push('DATABASE_URL uses a password published in this repository');
  }

  const webOrigin = required('WEB_ORIGIN');
  const parsedWebOrigin = parseUrl(webOrigin);
  if (webOrigin && !parsedWebOrigin?.protocol.startsWith('http')) {
    problems.push('WEB_ORIGIN must be an http or https URL');
  }

  const mpesaMode = oneOf('MPESA_MODE', ['simulate', 'daraja'] as const);
  if (mpesaMode === 'daraja') DARAJA_KEYS.forEach(required);

  const smsMode = oneOf('SMS_MODE', ['simulate', 'live'] as const, 'simulate');
  if (smsMode === 'live') required('KENYASMS_API_KEY');

  const apiDocs = oneOf(
    'API_DOCS',
    ['true', 'false'] as const,
    nodeEnv === 'production' ? 'false' : 'true',
  );

  const trustedProxies = read('TRUSTED_PROXIES') ?? '0';
  if (!/^\d+$/.test(trustedProxies) || Number(trustedProxies) > MAX_PROXIES) {
    problems.push(
      `TRUSTED_PROXIES must be a whole number from 0 to ${MAX_PROXIES}`,
    );
  }

  const sentryDsn = read('SENTRY_DSN');
  if (sentryDsn && !parseUrl(sentryDsn)) {
    problems.push('SENTRY_DSN must be a URL');
  }

  const demoMode =
    oneOf('DEMO_MODE', ['true', 'false'] as const, 'false') === 'true';
  const smtpUrl =
    nodeEnv === 'production' && !demoMode
      ? required('SMTP_URL')
      : (read('SMTP_URL') ?? 'smtp://localhost:1025');
  if (demoMode) {
    if (mpesaMode !== 'simulate') {
      problems.push('DEMO_MODE needs MPESA_MODE=simulate');
    }
    if (smsMode !== 'simulate') {
      problems.push('DEMO_MODE needs SMS_MODE=simulate');
    }
    if (!isLocalHost(smtpUrl)) {
      problems.push('DEMO_MODE cannot use an outside mail server (SMTP_URL)');
    }
  }

  const env: Env = {
    NODE_ENV: nodeEnv,
    DATABASE_URL: databaseUrl,
    REDIS_URL: required('REDIS_URL'),
    JWT_SECRET: secret('JWT_SECRET'),
    PGCRYPTO_KEY: secret('PGCRYPTO_KEY'),
    WEB_ORIGIN: parsedWebOrigin?.origin ?? '',
    PUBLIC_API_URL: (
      read('PUBLIC_API_URL') ?? `http://localhost:${read('PORT') ?? 3001}`
    ).replace(/\/+$/, ''),
    MPESA_MODE: mpesaMode,
    MPESA_BASE_URL: (
      read('MPESA_BASE_URL') ?? 'https://sandbox.safaricom.co.ke'
    ).replace(/\/+$/, ''),
    MPESA_CONSUMER_KEY: read('MPESA_CONSUMER_KEY'),
    MPESA_CONSUMER_SECRET: read('MPESA_CONSUMER_SECRET'),
    MPESA_PASSKEY: read('MPESA_PASSKEY'),
    MPESA_SHORTCODE: read('MPESA_SHORTCODE'),
    MPESA_CALLBACK_URL: read('MPESA_CALLBACK_URL'),
    SMTP_URL: smtpUrl,
    SMS_MODE: smsMode,
    KENYASMS_API_KEY: read('KENYASMS_API_KEY'),
    SENTRY_DSN: sentryDsn,
    API_DOCS: apiDocs === 'true',
    TRUSTED_PROXIES: Number(trustedProxies),
    DEMO_MODE: demoMode,
  };

  if (problems.length > 0) {
    // Values are left out on purpose: this message ends up in logs.
    throw new Error(`Invalid configuration:\n- ${problems.join('\n- ')}`);
  }
  return env;
}
