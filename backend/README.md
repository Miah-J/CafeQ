# CafeQ API

The NestJS application behind [CafeQ](../README.md). The main README explains how orders, payments
and stock work. This page covers running and changing the API.

## Run it

You need Node.js 22, PostgreSQL and Redis. Settings come from `.env` in the project's main folder;
[`.env.example`](../.env.example) lists them all. The API won't start while a required one is
missing.

```bash
npm install
npm run migration:run    # create or update the tables
npm run start:dev        # http://localhost:3001, restarts on changes
```

For production, run `npm run build` and then `npm run start:prod` with `NODE_ENV=production`.

## Test it

```bash
npm test                 # unit tests
npm run test:int         # integration tests, needs Docker running
npm run lint             # also fixes what it can
```

Integration tests start their own PostgreSQL and Redis containers and ignore `.env`.

## API docs

Open <http://localhost:3001/docs> for every route, its fields and the roles it is for. The OpenAPI
document is at `/docs-json`. In production both are off unless `API_DOCS=true`.

To try a route that needs a sign-in, call `POST /auth/login`, press **Authorize** and paste the token.

## Behind a proxy

Set `TRUSTED_PROXIES` to the number of proxies in front of the API, often 1 on a host. Without it all
visitors share the proxy's address, and with it the limit of 10 sign-in attempts a minute.

## Watch it

| What | How |
|---|---|
| Is it running? | `GET /health/live` answers 200 |
| Can it serve? | `GET /health/ready` answers 200, or 503 when PostgreSQL or Redis doesn't answer within 2 seconds |
| Logs | JSON lines in production, plain text otherwise. Each request has an ID, returned as `X-Request-Id` |
| Errors | Sent to Sentry, or a service that accepts its format, when `SENTRY_DSN` is set |

Passwords, tokens, codes, phone numbers, emails and keys are removed from logs and error reports.
Names can't be recognised in free text, so don't write them in a log message.

## Find your way

| Folder in `src` | Holds |
|---|---|
| `auth`, `users` | Sign-up, sign-in, roles, email and SMS |
| `menus` | Menus, dishes, photos and the count of portions left |
| `orders` | Placing orders, collection codes, expiry and the limit on unpaid portions |
| `payments` | M-Pesa, the wallet, and the one place that settles payments |
| `collection`, `kitchen` | Handing over food and live updates |
| `refund`, `loyalty`, `analytics` | Refunds, points and reports |
| `health`, `observability`, `docs` | Health checks, logs, error tracking and API docs |
| `config`, `db` | Settings, migrations, PostgreSQL and Redis |

## Rules to keep

- Everything that moves money locks rows in this order: order, payment, wallet, points.
- Only `settlement.service.ts` completes or fails a pending payment.
- Redis turns buyers away quickly, but PostgreSQL decides whether a portion is left.
- Tables change only through a new file in `src/db/migrations`.
