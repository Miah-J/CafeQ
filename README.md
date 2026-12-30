<div align="center">

# CafeQ

**Order lunch from class, pay with M-Pesa, and walk past the queue.**

A campus cafeteria system for students, the kitchen, the counter, the till and the office,
built so that a plate can't be sold twice and a payment can't be counted twice.

**[Try the live demo](https://cafeq-ochre.vercel.app)**

No sign-up or password. Payments are simulated. After a quiet spell, it takes about a minute to wake up.

[Screens](#screens) · [How it works](#how-an-order-works) · [Hard problems](#the-hard-problems) · [Architecture](#architecture) · [Tests](#tests) · [Run it](#run-it-locally) · [API](#api-reference)

[![CI](https://github.com/Miah-J/CafeQ/actions/workflows/ci.yml/badge.svg)](https://github.com/Miah-J/CafeQ/actions/workflows/ci.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![NestJS](https://img.shields.io/badge/NestJS-11-E0234E?logo=nestjs&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?logo=postgresql&logoColor=white)
![Redis](https://img.shields.io/badge/Redis-DC382D?logo=redis&logoColor=white)

<img src="docs/screenshots/landing.webp" alt="CafeQ landing page: Order at 11:50, eat at 12:40, beside a large harvest bowl and a collection code" width="100%">

</div>

## What it does

Lunch at a campus cafeteria happens all at once. Everyone arrives in the same hour, the kitchen
guesses how much to cook, and popular dishes run out while people are still queueing for them.

CafeQ moves the ordering and paying out of the queue:

- **Students** see what is left, order, pay by M-Pesa or wallet, and get a 6-character collection code.
- **The kitchen** sees each paid order, what is in it and how long it has waited.
- **The counter** types in the code and hands over each dish.
- **The till** sells to walk-in customers from the same stock.
- **Admins** run menus, refunds, staff accounts and reports.

Anything a student paid for but didn't collect is refunded to their wallet at the end of the day.

## Screens

These are pictures of the working app. The people, orders and figures in them are sample data.

### Student

<table>
  <tr>
    <td width="25%"><img src="docs/screenshots/menu.webp" alt="Mobile menu with live portion counts for each dish"></td>
    <td width="25%"><img src="docs/screenshots/order.webp" alt="Order page paying KES 150 from the wallet and KES 170 by M-Pesa"></td>
    <td width="25%"><img src="docs/screenshots/waiting.webp" alt="Ticket waiting for the M-Pesa PIN"></td>
    <td width="25%"><img src="docs/screenshots/ticket.webp" alt="Paid ticket with a large collection code"></td>
  </tr>
  <tr>
    <td><b>Menu.</b> Portions update live, with filters for diet and price.</td>
    <td><b>Order.</b> Pay from the wallet, by M-Pesa, or part each. Loyalty points take money off.</td>
    <td><b>Payment.</b> The page follows the M-Pesa prompt by itself.</td>
    <td><b>Ticket.</b> The code appears once the whole order is paid.</td>
  </tr>
</table>

### Kitchen

<img src="docs/screenshots/kitchen.webp" alt="Kitchen screen with one card per order, large codes, and a red card for an order waiting 19 minutes" width="100%">

Big codes that can be read from across the room, the longest wait first, and orders older than
15 minutes in red. Portions left run along the top, and staff can add more from the same screen.

### Counter and till

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/server.webp" alt="Counter screen showing an order found by its code, with a hand over button for each dish"></td>
    <td width="50%"><img src="docs/screenshots/cashier.webp" alt="Till with dishes on the left and the current sale on the right"></td>
  </tr>
  <tr>
    <td><b>Counter.</b> Find the order by code, then hand over one dish at a time. Two counters can serve the same order.</td>
    <td><b>Till.</b> Cash or M-Pesa for walk-ins, optionally linked to a student number.</td>
  </tr>
</table>

### Admin

<img src="docs/screenshots/analytics.webp" alt="Analytics page with revenue, orders, best sellers and slowest sellers for the last seven days" width="100%">

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/menus.webp" alt="Menu editor listing today's dishes with edit, sold out and remove buttons"></td>
    <td width="50%"><img src="docs/screenshots/orders.webp" alt="Order list with status, amount, payment method and a refund button"></td>
  </tr>
  <tr>
    <td><b>Menus.</b> Plan a day, upload photos, publish, and change portions during service.</td>
    <td><b>Orders.</b> Every order with its payment, single refunds and CSV export.</td>
  </tr>
</table>

### The lunch rush

<img src="docs/screenshots/rush.webp" alt="Lunch rush simulation: 300 students, 50 bowls, 50 sold and 250 told no" width="100%">

The landing page lets visitors race 300 simulated students for 50 bowls. This version runs only in
the browser, to explain the rule. The real rule is tested against the API: see
[Never sell a plate twice](#1-never-sell-a-plate-twice).

## How an order works

```mermaid
sequenceDiagram
    actor S as Student
    participant W as Web app
    participant A as API
    participant R as Redis
    participant P as PostgreSQL
    participant M as M-Pesa

    S->>W: Choose dishes, press Pay
    W->>A: POST /orders
    A->>R: Reserve portions (Lua script)
    A->>P: Check saved orders, save the order as PENDING
    W->>A: POST /payments/pay
    A->>P: Take the wallet part, if any
    A->>M: Send a prompt for the rest
    M-->>S: Enter your PIN
    M-->>A: Callback (a hint, not proof)
    A->>M: Ask what really happened
    M-->>A: Paid
    A->>P: Settle once, confirm the order, create the code
    A-->>W: Live stock update
    W-->>S: Collection code
```

An order is always in one of these states:

```mermaid
stateDiagram-v2
    [*] --> PENDING
    PENDING --> CONFIRMED: fully paid
    PENDING --> FAILED: payment declined
    PENDING --> EXPIRED: not paid in time
    CONFIRMED --> PARTIALLY_COLLECTED: some dishes handed over
    CONFIRMED --> COLLECTED: everything handed over
    CONFIRMED --> REFUNDED: nothing collected
    PARTIALLY_COLLECTED --> COLLECTED
    PARTIALLY_COLLECTED --> PARTIALLY_REFUNDED: the rest refunded
```

When an order fails or expires, its portions go back on sale, and any wallet money and points it
used are returned.

## The hard problems

### 1. Never sell a plate twice

Hundreds of people may order the last portions within seconds. Two layers handle it.

**Redis turns most buyers away quickly.** A Lua script checks and reduces the count in one step, so
no other request can slip in between:

```lua
if redis.call('EXISTS', KEYS[2]) == 1 then
  return math.max(0, tonumber(redis.call('GET', KEYS[1]) or 0))
end
local current = redis.call('GET', KEYS[1])
if not current then return -1 end
if tonumber(current) < tonumber(ARGV[1]) then return -2 end
redis.call('SET', KEYS[2], 1, 'EX', ARGV[2])
return redis.call('DECRBY', KEYS[1], ARGV[1])
```

`KEYS[2]` marks this one change. After a lost connection the Redis client sends unanswered commands
again, and without the mark an order for 2 portions could take 4. The [load tests](load-tests/README.md)
found that bug by cutting connections during a rush.

**PostgreSQL has the last word.** A Redis count can be wrong after a crash or a restore. So the
transaction that saves an order also locks the dish and counts the portions in saved orders. If
Redis was too generous, the order is still refused.

An unpaid order holds its portions for 10 minutes, or up to 30 while an M-Pesa prompt is open. One
person can hold at most 10 unpaid portions, so nobody can empty the menu without paying.

The integration test sends 300 students' orders for 50 plates and expects exactly 50 sales. Other
tests wipe Redis, or bring it back with an old count, and expect the same result.

Code: [`stock.service.ts`](backend/src/menus/stock.service.ts),
[`reservation-expiry.service.ts`](backend/src/orders/reservation-expiry.service.ts)

### 2. Never trust a payment callback

M-Pesa reports results by calling a public URL, and the callback isn't signed. Anyone who finds
the URL could post "payment successful".

CafeQ treats a callback only as a hint. It then asks M-Pesa directly, and only that answer moves
money. The same check runs every 5 seconds for open payments, so a lost callback doesn't lose a
payment.

- **One place settles payments.** It locks the order and the payment, and does nothing if the payment is already settled. Ten confirmations racing each other credit one top-up.
- **Each callback URL is unique.** It ends in an HMAC of the payment ID, which finds the payment even when M-Pesa's reply to the original request was lost.
- **Unclear answers stay open.** A timeout isn't treated as a failure, because the student may still have paid.
- **Late money is kept.** If a payment arrives after the order expired, it goes to the student's wallet.
- **Prompts aren't resent automatically.** A blind retry could charge someone twice.

Code: [`settlement.service.ts`](backend/src/payments/settlement.service.ts),
[`daraja.provider.ts`](backend/src/payments/providers/daraja.provider.ts),
[`callback-key.ts`](backend/src/payments/callback-key.ts)

### 3. A wallet that always adds up

Every change to a balance is also a row in `wallet_entries`, written in the same transaction. The
balance is always the sum of its entries.

Each entry has a key that names its cause, such as `refund:<order id>`. Using a key again does
nothing, so a repeated job or request can't pay twice. Row locks stop two browser tabs from
spending the same money, and a database constraint refuses a negative balance.

Code: [`wallet.service.ts`](backend/src/payments/wallet.service.ts)

### 4. Refund what was paid, not what it cost

At 23:59 Nairobi time, a job refunds every paid dish that nobody collected.

Refunds use the money actually paid, not the menu price. If points covered part of the order, the
refund returns money and points in proportion, rounded down to whole shillings and never more than
was paid. Student refunds go to the CafeQ wallet, not back to M-Pesa. Walk-in customers without an
account are refunded in cash at the counter.

Running the job twice at the same moment still refunds once, and an item can't be both collected
and refunded.

Code: [`refund.service.ts`](backend/src/refund/refund.service.ts),
[`refund-calculator.ts`](backend/src/refund/refund-calculator.ts)

### 5. Reports that match the money

Joining orders, items and payments in one query repeats rows, which quietly inflates totals. Each
table is added up before it is joined, so a lunch paid in two parts counts once. Top-ups don't
count as revenue until they are spent, refunds are subtracted, and days follow Nairobi time.

Code: [`analytics.service.ts`](backend/src/analytics/analytics.service.ts)

## Security

| Area | What CafeQ does |
|---|---|
| Access | JWT sign-in with five roles. Another student's order returns 404, the same as one that doesn't exist |
| Passwords | Hashed with bcrypt and never returned by the API |
| Verification codes | Created with a secure random generator, valid for 10 minutes, locked after 5 wrong guesses |
| Rate limits | 10 requests a minute per IP address on each public sign-in, sign-up and password route |
| Logs | Each request has an ID. Passwords, tokens, codes and contact details are removed before anything is written |
| Personal data | Names and phone numbers are encrypted in PostgreSQL with `pgcrypto` |
| Audit log | Database triggers record changes to users and payments, without names, phone numbers or password hashes |
| Uploads | JPEG, PNG and WebP up to 5 MB, identified by their content instead of their name |
| Browser access | One allowed origin for the API and live updates, plus Helmet's security headers |
| Live updates | Every socket needs a valid token, and collection events are for staff only |
| Settings | The API won't start with missing, placeholder or previously published secrets |

## Architecture

The API is one NestJS application split into modules. PostgreSQL holds the truth, and Redis holds
fast counters and short-lived codes.

```mermaid
flowchart LR
    subgraph Web["Web app: Next.js 16, React 19"]
        ST[Student]
        KI[Kitchen]
        CO[Counter]
        TI[Till]
        AD[Admin]
    end

    subgraph API["API: NestJS 11"]
        HTTP["REST routes<br/>JWT, roles, validation"]
        WS["Socket.IO<br/>/kitchen, /server-lookup"]
        SVC["Auth, menus, orders, payments,<br/>collection, refunds, loyalty, analytics"]
        JOBS["Background jobs<br/>confirm payments, expire orders, refund"]
    end

    PG[(PostgreSQL)]
    RE[(Redis)]
    MP[M-Pesa Daraja]
    MSG[Email and SMS]

    Web -->|HTTP| HTTP
    WS -->|live updates| Web
    HTTP --> SVC
    JOBS --> SVC
    SVC --> WS
    SVC --> PG
    SVC --> RE
    SVC <--> MP
    SVC --> MSG
```

| Job | Runs | Does |
|---|---|---|
| Confirm payments | Every 5 seconds | Asks M-Pesa about open payments. Older ones are checked once a minute, then once an hour after a day |
| Expire orders | Every minute | Cancels unpaid orders and puts their portions back on sale |
| Refund | 23:59 Nairobi time | Refunds paid dishes that weren't collected |

### Built with

| Part | Technology | Why |
|---|---|---|
| Web app | Next.js 16, React 19, CSS Modules, Tailwind CSS 4 | One app with a separate page for each role |
| Charts | Recharts | Admin reports |
| API | NestJS 11, TypeScript | Clear modules, guards and validation |
| Database | PostgreSQL, TypeORM 1 | Transactions and row locks for money and stock |
| Counters and codes | Redis, ioredis | Atomic scripts and values that expire |
| Live updates | Socket.IO | Stock and collection changes without refreshing |
| Payments | Safaricom Daraja | M-Pesa prompts (STK Push) and status checks |
| Messages | Nodemailer, KenyaSMS | Codes, reset links and payment confirmations |
| API docs | OpenAPI (Swagger) | Generated from the code, so they match it |
| Tests | Jest, Supertest, Testcontainers, Playwright, axe | API and browser tests against real PostgreSQL and Redis |

### Data model

```mermaid
erDiagram
    users ||--o| students : "is a"
    users ||--o| cashiers : "is a"
    users ||--o| administrators : "is a"
    users ||--o| wallets : has
    users ||--o{ wallet_entries : "moves money"
    users ||--o{ orders : places
    menus ||--o{ dishes : lists
    orders ||--|{ order_items : contains
    dishes ||--o{ order_items : "sold as"
    orders ||--o{ payments : "paid by"
    orders ||--o| reference_numbers : "collected with"
    students ||--o| loyalty_accounts : has
    loyalty_accounts ||--o{ loyalty_transactions : records
```

`audit_logs` and `academic_events` (exam weeks and breaks, shown in the reports) stand alone.

<details>
<summary><b>What each table holds</b></summary>

| Table | Holds |
|---|---|
| `users` | Sign-in details, role, encrypted name and phone number |
| `students`, `cashiers`, `administrators` | Details for one role, such as the student number |
| `menus`, `dishes` | A day's menu, prices, diet tags and portions made |
| `orders`, `order_items` | What was ordered, at what price, and what was collected |
| `payments` | Every payment, top-up and refund, with the reason when one fails |
| `wallets`, `wallet_entries` | Current balance, and every change to it |
| `reference_numbers` | The 6-character collection codes |
| `loyalty_accounts`, `loyalty_transactions` | Points and how they were earned or spent |
| `academic_events` | Exam weeks and semester breaks |
| `audit_logs` | Changes to users and payments |
| `kitchen_tickets` | Left over from an early design and not used |

</details>

### Loyalty points

- 1 point for every KES 10 spent on an order that is collected.
- 1 point takes KES 1 off. At least 50 points at a time, up to 30% of an order, 3 times a day.
- Points used on a dish that is refunded are given back.

## Tests

**406 tests: 187 unit, 190 integration and 29 in a real browser.** Integration tests start real
PostgreSQL and Redis containers, build the schema with the same migrations, and call the real API.
GitHub runs all three sets on every pull request and every push to `main`.

| Integration tests | Tests | Examples of what they prove |
|---|---:|---|
| Reservations and old menus | 35 | 300 students buy exactly 50 plates; an old Redis count can't oversell; a lost connection can't hide portions |
| Public demo | 32 | Visitors can't see each other's orders; it refuses to start on a database with real accounts |
| Analytics | 26 | A split payment counts once; refunds are subtracted |
| Settlement | 23 | A forged callback changes nothing; a paid order can't be settled twice |
| Access and sign-in limits | 19 | Other people's orders stay hidden; fake images are refused; a forged address doesn't avoid the limit |
| Logs, errors, health and API docs | 17 | Secrets stay out of the logs; the API reports when Redis or PostgreSQL is down |
| Wallet | 14 | Two tabs can't spend the same balance; the balance equals its entries |
| Refunds | 10 | Two jobs at once refund once; unpaid orders aren't refunded |
| Live updates | 9 | No token, no connection; students can't follow the counter |
| Migrations | 4 | They build the schema once and can adopt an older database |
| Loyalty | 1 | Requests at the same moment open one points account |

The browser tests click through the web app against the real API: split and declined payments, two
students racing for the last portion, kitchen to counter, the till, menus and refunds, which pages
each role can open, and accessibility on phones and desktops.

```bash
cd backend
npm test            # unit tests
npm run test:int    # integration tests, needs Docker running

cd ../frontend
npx playwright install --only-shell chromium   # once
npm run test:e2e         # browser tests, needs Docker running
npm run test:e2e:demo    # browser tests of the public demo
```

### Under load

The [load tests](load-tests/README.md) send a lunch hour's traffic to the production build, then
check the data with 14 rules. Each scenario ran three times at full size, and every rule held in all
nine runs:

- **Rush:** 500 students order the same dish at once. Exactly 200 of 200 portions were sold, and the
  other 300 students were told it was sold out.
- **Lunch:** five minutes of browsing, orders, payments, kitchen and counter work, with more than
  1,700 orders in each run.
- **Browse:** two minutes of up to 200 menu requests a second.

The computer was busy with other work, so the response times varied too much to quote. In one lunch
run, six kitchen requests timed out. In a rush, orders for the same dish wait for each other in
PostgreSQL, which is the first thing to speed up.

## Run it locally

### With Docker

You need only **Docker** and **Git**. No accounts, keys or settings are needed.

```bash
git clone https://github.com/Miah-J/CafeQ.git
cd CafeQ
docker compose up --wait
```

The first run downloads and builds everything, so it can take several minutes. Then open
**http://localhost:3000** and sign in with an account from [the table below](#sample-accounts).
Emails and texts arrive at http://localhost:8025, and M-Pesa is simulated.

- Pause and carry on: `docker compose stop`, then `docker compose start`
- Delete all data and start again: `docker compose down -v`
- If a port is taken, set `CAFEQ_WEB_PORT`, `CAFEQ_API_PORT` or `CAFEQ_MAIL_PORT`

### Public demo

In demo mode, visitors sign in as a student, kitchen, counter, cashier or admin with one click. The
people are invented and payments are simulated. It's live at
[cafeq-ochre.vercel.app](https://cafeq-ochre.vercel.app). To run your own copy, in Bash:

```bash
CAFEQ_DEMO=true docker compose -p cafeq-demo up --wait
```

[Running CafeQ as a public demo](docs/public-demo.md) covers PowerShell, hosting, limits and resets.

### For development

You need **Node.js 22**, **Docker** and **Git**. M-Pesa, email and SMS are simulated by default, so
no accounts or keys are needed.

#### 1. Get the code

```bash
git clone https://github.com/Miah-J/CafeQ.git
cd CafeQ
npm install --prefix backend
npm install --prefix frontend
```

#### 2. Start PostgreSQL, Redis and a test inbox

```bash
docker run -d --name cafeq-postgres -e POSTGRES_PASSWORD=choose-a-password -e POSTGRES_DB=cafeq -p 127.0.0.1:5432:5432 postgres:16-alpine
docker run -d --name cafeq-redis -p 127.0.0.1:6379:6379 redis:7-alpine
docker run -d --name cafeq-mail -p 127.0.0.1:1025:1025 -p 127.0.0.1:8025:8025 axllent/mailpit
```

#### 3. Add your settings

Copy `.env.example` to `.env` in the project's main folder and fill in three values:

```env
DATABASE_URL=postgresql://postgres:choose-a-password@localhost:5432/cafeq
JWT_SECRET=<first generated value>
PGCRYPTO_KEY=<second generated value>
```

Run this twice to generate the two secrets:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Keep `PGCRYPTO_KEY` safe. Names and phone numbers can't be read without it.

#### 4. Create the tables and sample data

```bash
cd backend
npm run migration:run
node seed-test-users.js
node seed-wallet.js
node seed-active-menu.js
```

Add the admin and kitchen accounts, using your own `PGCRYPTO_KEY`:

```bash
docker cp ../database/seed.sql cafeq-postgres:/tmp/seed.sql
docker exec cafeq-postgres psql -U postgres -d cafeq -v pgcrypto_key=YOUR_PGCRYPTO_KEY -f //tmp/seed.sql
```

#### 5. Start it

```bash
# In backend
npm run start:dev

# In frontend, in a second terminal
npm run dev
```

Open **http://localhost:3000**. The API runs on port 3001 with its docs at
http://localhost:3001/docs, and emails and texts arrive at http://localhost:8025.

### Sample accounts

| Role | Email | Password | Opens |
|---|---|---|---|
| Student | `student@strathmore.edu` | `password123` | `/menu` |
| Cashier | `cashier@strathmore.edu` | `password123` | `/cashier` |
| Serving staff | `server@cafeq.com` | `password123` | `/server` |
| Kitchen | `kitchen@cafeq.com` | `admin123` | `/kitchen` |
| Admin | `admin@cafeq.com` | `admin123` | `/admin` |

These passwords are public. Use them only on your own computer.

New students can sign up only with an `@strathmore.edu` address. Locally, codes go to the test inbox,
so the address doesn't have to exist.

<details>
<summary><b>All settings</b></summary>

| Setting | Needed | Meaning |
|---|---|---|
| `DATABASE_URL` | Yes | PostgreSQL address |
| `REDIS_URL` | Yes | Redis address |
| `JWT_SECRET` | Yes | Signs sign-in tokens, at least 32 characters |
| `PGCRYPTO_KEY` | Yes | Encrypts names and phone numbers, at least 32 characters |
| `WEB_ORIGIN` | Yes | The only web address the API accepts |
| `MPESA_MODE` | Yes | `simulate` approves after 3 seconds, `daraja` uses Safaricom |
| `MPESA_CONSUMER_KEY`, `MPESA_CONSUMER_SECRET`, `MPESA_PASSKEY`, `MPESA_SHORTCODE`, `MPESA_CALLBACK_URL` | With `daraja` | Your Daraja app's details |
| `MPESA_BASE_URL` | No | Safaricom's sandbox by default |
| `PUBLIC_API_URL` | No | Used in links to uploaded photos |
| `SMTP_URL` | In production | The local test inbox by default |
| `SMS_MODE` | No | `simulate` sends texts to the inbox, `live` uses KenyaSMS |
| `KENYASMS_API_KEY` | With `live` | Your KenyaSMS key |
| `API_DOCS` | No | Shows the API docs at `/docs`. On by default, except in production |
| `TRUSTED_PROXIES` | Behind a proxy | How many proxies stand in front of the API, so sign-in limits count visitors. 0 by default |
| `SENTRY_DSN` | No | Turns on error tracking with Sentry |
| `NEXT_PUBLIC_API_URL` | No | API address used by the web app, `http://localhost:3001` by default. Set it before building |

</details>

<details>
<summary><b>Using the M-Pesa sandbox</b></summary>

1. Create an app on the [Daraja portal](https://developer.safaricom.co.ke) and copy its details into `.env`.
2. Set `MPESA_MODE=daraja`.
3. Set `MPESA_CALLBACK_URL` to a public address that reaches your API, ending in `/payments/mpesa/callback`. CafeQ adds the payment's own key to the end.
4. Restart the API.

`node start_tunnel.js` can open a temporary public address through serveo.net and write it to `.env`.
It makes your local API reachable from the internet while it runs.

</details>

## API reference

Every route needs a sign-in token unless it is marked public. Run the API and open `/docs` for the
full details of each one.

<details>
<summary><b>Accounts</b></summary>

| Method | Route | Who |
|---|---|---|
| POST | `/auth/register/send-otp` | Public |
| POST | `/auth/register` | Public |
| POST | `/auth/login` | Public |
| POST | `/auth/forgot-password` | Public |
| POST | `/auth/reset-password` | Public |
| GET | `/auth/me` | Signed in |
| POST | `/auth/provision` | Admin |

</details>

<details>
<summary><b>Menus</b></summary>

| Method | Route | Who |
|---|---|---|
| GET | `/menus/active` | Public |
| GET, POST | `/menus` | Admin |
| PATCH, DELETE | `/menus/:menuId` | Admin |
| POST | `/menus/:menuId/publish` | Admin |
| POST | `/menus/:menuId/unpublish` | Admin |
| POST | `/menus/:menuId/dishes` | Admin |
| PATCH | `/menus/dishes/:dishId` | Admin, kitchen |
| PATCH | `/menus/dishes/:dishId/sold-out` | Admin, kitchen |
| DELETE | `/menus/dishes/:dishId` | Admin |
| POST | `/menus/upload-image` | Admin |

</details>

<details>
<summary><b>Orders and payments</b></summary>

| Method | Route | Who |
|---|---|---|
| POST | `/orders` | Signed in |
| GET | `/orders/:id` | Its owner, admin, or a cashier for counter orders |
| GET | `/orders/student/:studentNumber` | Cashier |
| POST | `/orders/cashier` | Cashier |
| POST | `/payments/pay` | The order's owner |
| POST | `/payments/stk-push` | The order's owner |
| POST | `/payments/wallet/topup` | Signed in |
| GET | `/payments/wallet/balance` | Signed in |
| GET | `/payments/history` | Signed in |
| GET | `/payments/status/:orderId` | Anyone allowed to see the order |
| GET | `/payments/status/payment/:paymentId` | The payment's owner |
| POST | `/payments/mpesa/callback/:key` | Public, for M-Pesa |

</details>

<details>
<summary><b>Kitchen, counter, refunds and loyalty</b></summary>

| Method | Route | Who |
|---|---|---|
| GET | `/kitchen/dishes` | Kitchen, serving staff, admin |
| GET | `/kitchen/tickets` | Kitchen, serving staff, admin |
| GET | `/collection/lookup/:referenceCode` | Serving staff, admin |
| POST | `/collection/collect/:orderItemId` | Serving staff |
| POST | `/refund/trigger` | Admin |
| POST | `/refund/order/:orderId` | Admin |
| GET | `/loyalty/status` | Signed in |
| GET | `/loyalty/history` | Signed in |
| GET | `/loyalty/admin/stats` | Admin |

</details>

<details>
<summary><b>Reports</b></summary>

All of these are for admins.

| Method | Route |
|---|---|
| GET | `/analytics/revenue` |
| GET | `/analytics/orders` |
| GET | `/analytics/low-stock` |
| GET | `/analytics/records` |
| GET | `/analytics/dashboard` |
| GET | `/analytics/export-csv` |
| GET, POST | `/analytics/academic-events` |
| DELETE | `/analytics/academic-events/:id` |

</details>

<details>
<summary><b>Live updates (Socket.IO)</b></summary>

| Namespace | Event | Who | Sent when |
|---|---|---|---|
| `/kitchen` | `dish:updated` | Signed in | Portions are sold, returned or added |
| `/server-lookup` | `order:item_collected` | Serving staff, kitchen, admin | A dish is handed over |
| `/server-lookup` | `order:completed` | Serving staff, kitchen, admin | The whole order is collected |

</details>

<details>
<summary><b>Health</b></summary>

| Method | Route | Who |
|---|---|---|
| GET | `/health/live` | Public. The API is running |
| GET | `/health/ready` | Public. PostgreSQL and Redis answer too |

</details>

[Postman collections](database) for older versions of the API are in the `database` folder.

## Project layout

```
backend/
  src/
    auth/         sign-up, sign-in, roles, email and SMS
    menus/        menus, dishes, photos and stock
    orders/       orders, collection codes, expiry
    payments/     M-Pesa, settlement and wallet
    collection/   handing over dishes
    kitchen/      kitchen orders and live stock
    refund/       refunds and the daily job
    loyalty/      points
    analytics/    reports and CSV export
    demo/         one-click sign-in and sample data
    health/       checks for hosts
    observability/ logs and error tracking
    db/           Redis connection and migrations
  test/integration/
frontend/
  src/app/        one folder per page
  src/components/ shared parts
  src/lib/        API client, cart, session, live updates
  e2e/            browser tests
database/         original SQL, seed data
load-tests/       k6 scenarios and data checks
docs/screenshots/
```

## What's next

- **M-Pesa sandbox.** The payment code was rewritten recently. It is tested with a simulated provider and still needs a full run against Safaricom's sandbox.
- **Measurements.** Response times still need a quiet computer, and there has been no user trial, so this page gives no speed or usage figures.
- **More than one server.** Live updates and rate limits are kept in memory, so the API has to run as a single copy.
- **Cash refunds.** A walk-in refund is marked as done before the cash is handed over.
- **Sessions.** Sign-ins last 24 hours and can't be ended early from the server.
- **Kitchen progress.** Ticked-off dishes are remembered only by that browser tab, not shared between screens.
- **Sign-in limits.** The limit counts by IP address, which is too strict for a campus that shares one.

## Team

- **Nehemiah Wanjala** ([@Miah-J](https://github.com/Miah-J)): accounts and roles, menus, live stock, orders, payments and wallet, loyalty and analytics.
- **Khillon Makwana** ([@khillon-makwana](https://github.com/khillon-makwana)): the first versions of the kitchen screen, collection counter and refund job, and an earlier redesign of the web app.

Dish photos are from Pexels and Unsplash: see the [photo credits](frontend/public/photos/CREDITS.md).
The typeface is Funnel Display, under the [SIL Open Font License](frontend/src/fonts/OFL.txt).

## Licence

No open-source licence has been chosen, so all rights are reserved.
