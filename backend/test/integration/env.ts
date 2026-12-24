import { randomBytes } from 'crypto';

// Runs before each suite is loaded. Every value the app reads is set here, and
// the developer's .env is ignored when NODE_ENV is "test", so these tests
// cannot reach a real service.
const database = new URL(process.env.INT_POSTGRES_URL!);
database.pathname = `/test_${randomBytes(6).toString('hex')}`;

Object.assign(process.env, {
  NODE_ENV: 'test',
  DATABASE_URL: database.toString(),
  REDIS_URL: `${process.env.INT_REDIS_URL}/${process.env.JEST_WORKER_ID ?? 1}`,
  JWT_SECRET: randomBytes(32).toString('hex'),
  PGCRYPTO_KEY: randomBytes(32).toString('hex'),
  WEB_ORIGIN: 'http://localhost:3000',
  MPESA_MODE: 'simulate',
  SMS_MODE: 'simulate',
  DEMO_MODE: 'false',
});
