import { validateEnv } from './env.validation';

export default () => {
  const env = validateEnv(process.env);
  return {
    database: { url: env.DATABASE_URL },
    redis: { url: env.REDIS_URL },
    jwt: { secret: env.JWT_SECRET, expiresIn: '24h' },
    pgcrypto: { key: env.PGCRYPTO_KEY },
    web: { origin: env.WEB_ORIGIN },
    api: { publicUrl: env.PUBLIC_API_URL },
    proxies: { trusted: env.TRUSTED_PROXIES },
    docs: { enabled: env.API_DOCS },
    demo: { enabled: env.DEMO_MODE },
    mpesa: {
      mode: env.MPESA_MODE,
      baseUrl: env.MPESA_BASE_URL,
      consumerKey: env.MPESA_CONSUMER_KEY,
      consumerSecret: env.MPESA_CONSUMER_SECRET,
      passkey: env.MPESA_PASSKEY,
      shortcode: env.MPESA_SHORTCODE,
      callbackUrl: env.MPESA_CALLBACK_URL,
    },
    smtp: { url: env.SMTP_URL },
    sms: {
      mode: env.SMS_MODE,
      apiKey: env.KENYASMS_API_KEY,
      senderId: process.env.KENYASMS_SENDER_ID || 'CafeQ',
      baseUrl: process.env.KENYASMS_BASE_URL || 'https://kenyasms.com/api/v1',
      sandbox: process.env.SMS_SANDBOX === 'true',
      messageType: process.env.KENYASMS_MESSAGE_TYPE || 'transactional',
    },
  };
};
