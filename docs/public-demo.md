# Running CafeQ as a public demo

In demo mode anyone can sign in as a student, kitchen, counter, cashier or
admin with one click and no password. The people are invented and the payments
are simulated.

- [What visitors can do](#what-visitors-can-do)
- [What resets, and when](#what-resets-and-when)
- [Try it on your computer](#try-it-on-your-computer)
- [Render and Vercel](#render-and-vercel)
- [Railway](#railway)
- [Oracle Cloud](#oracle-cloud)
- [Check it before you share it](#check-it-before-you-share-it)

## What visitors can do

Each student visitor gets a new account with KES 1,000 and 120 points, so
nobody sees another visitor's ticket or balance. The four staff accounts are
shared.

| Switched off | Still works |
|---|---|
| Sign-up, passwords and adding staff | Ordering, paying and collecting |
| Email and texts | Selling at the till |
| Uploading photos | Changing prices and portions |
| Adding, removing and renaming dishes | Refunding one order |
| Creating, ending and moving menus | All reports and downloads |

The API won't start in demo mode with real M-Pesa, live texts or an outside
mail server. It also won't start on a database that holds other accounts.

One address can sign in 10 times a minute, make 60 changes a minute and read
600 times a minute.

## What resets, and when

| When | What happens |
|---|---|
| Every minute | Sample orders older than 25 minutes are collected, and a new one arrives while someone is visiting |
| 10 minutes after a dish sells out | It gets more portions |
| Every 2 hours | Prices and portions go back to normal |
| 2 hours after a visitor's order | If it wasn't collected, the money returns to their wallet |
| 25 hours after a visitor signs in | Their account and orders are deleted |
| At midnight in Nairobi | The menu moves to the new day, and orders in progress carry on |

Reports always show the last 28 days.

## Try it on your computer

You need Docker. The second name keeps the demo's data apart from a normal copy.

```bash
CAFEQ_DEMO=true docker compose -p cafeq-demo up --wait
```

In PowerShell:

```powershell
$env:CAFEQ_DEMO = 'true'; docker compose -p cafeq-demo up --wait
```

Open http://localhost:3000. To delete it all, run
`docker compose -p cafeq-demo down -v`.

## Render and Vercel

Free, with two limits. Render stops the API after 15 minutes without visitors
and takes about a minute to start it again. The free database expires after 30
days. The web app is on Vercel, so its pages open at once. It wakes the API as
soon as somebody arrives and says so at the top of the page. Read
[Render's limits](https://render.com/docs/free) first: they were checked on 30
December 2026.

[`render.yaml`](../render.yaml) sets up the API, PostgreSQL and Redis. The
[live demo](https://cafeq-ochre.vercel.app) has run this way since 30 December
2026.

**1. Create the web app.** In [Vercel](https://vercel.com/new), import this
repository. Set **Root Directory** to `frontend` and add two variables:

```
NEXT_PUBLIC_DEMO_MODE=true
NEXT_PUBLIC_API_URL=https://cafeq-api.onrender.com
```

Deploy it. Vercel makes a project's first deployment public, whichever branch it
comes from. Note the project's address. Vercel adds a word if the name is taken,
as in `https://cafeq-ochre.vercel.app`. It can't reach the API yet.

In the project's settings, change the Node.js version to 22.x and redeploy.
CafeQ is tested on 22, but Vercel starts new projects on 26.

**2. Create the API.** In the [Render Dashboard](https://dashboard.render.com),
choose **New > Blueprint** and connect this repository. Render asks for
`WEB_ORIGIN`: enter the web app's main address, with `https://` and no slash at
the end. Choose **Deploy Blueprint**. Render makes the secrets itself.

**3. Compare the addresses.** Open `cafeq-api` in Render. If its address isn't
`https://cafeq-api.onrender.com`, correct `NEXT_PUBLIC_API_URL` in Vercel and
redeploy there. The web app keeps the address from the moment it's built.

**4. Do the checks** [below](#check-it-before-you-share-it). Use the web app's
main address. Vercel's preview addresses ask for a Vercel sign-in and can't reach
the API.

**Every 30 days**, before the database expires, delete `cafeq-db` in Render.
Then open the Blueprint and choose **Manual sync**, which creates a new one.
The API fills it with fresh sample data.

## Railway

Always awake. The Hobby plan costs $5 a month, which includes $5 of use.
The trial is free for 30 days and needs no card. The free plan allows only
three services, and CafeQ needs four. Prices were read on 23 December 2026:
check [railway.com/pricing](https://railway.com/pricing) first.

These steps follow Railway's documentation. They haven't been tried on a real
account yet.

**1. Make two secrets.** Run this twice and keep both results somewhere safe:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

**2. Create the project.** Sign up at [railway.com](https://railway.com) and
choose **Empty project**. Add a **PostgreSQL** database, a **Redis** database
and two empty services named `api` and `web`. The names matter, because the
settings below use them. If Railway names the databases anything other than
`Postgres` and `Redis`, change the settings to match.

**3. Add the variables.** Each service has a **Variables** tab.

For `api`:

```
RAILWAY_DOCKERFILE_PATH=/backend/Dockerfile
PORT=3001
DEMO_MODE=true
MPESA_MODE=simulate
SMS_MODE=simulate
TRUSTED_PROXIES=2
DATABASE_URL=${{Postgres.DATABASE_URL}}
REDIS_URL=${{Redis.REDIS_URL}}?family=0
WEB_ORIGIN=https://${{web.RAILWAY_PUBLIC_DOMAIN}}
PUBLIC_API_URL=https://${{api.RAILWAY_PUBLIC_DOMAIN}}
JWT_SECRET=the first secret
PGCRYPTO_KEY=the second secret
```

For `web`:

```
PORT=3000
NEXT_PUBLIC_DEMO_MODE=true
NEXT_PUBLIC_API_URL=https://${{api.RAILWAY_PUBLIC_DOMAIN}}
```

**4. Give both an address.** In each service, open **Settings**, then
**Networking**, and choose **Generate Domain**. The port is 3001 for `api` and
3000 for `web`.

**5. Change these settings.**

| Setting | `api` | `web` |
|---|---|---|
| Root Directory | leave empty | `/frontend` |
| Pre-deploy command | `node /app/scripts/setup-database.js` | none |
| Healthcheck path | `/health/ready` | `/` |
| Replicas | 1 | 1 |
| Serverless | off | off |

Keep `api` at one replica. Two would both run the resets.

**6. Connect the code.** In both services, choose **Connect Repo**, pick this
repository and the `main` branch, then choose **Deploy**. Each push to `main`
then deploys again.

The web app keeps the API's address from the moment it's built. If that address
changes, or was missing during the first build, redeploy `web`.

**7. Limit the cost.** Set an email alert and a hard limit on the
[usage page](https://railway.com/workspace/usage). The lowest hard limit is
$10, and reaching it takes the demo offline.

**8. Do the checks** [below](#check-it-before-you-share-it).

## Oracle Cloud

Free, but you look after the server, the domain and the updates. The Always
Free Arm server has 2 processors and 12 GB of memory. Oracle asks for a card to
check who you are, can run out of free servers, and can take back idle ones.
CafeQ's images run on Arm. The steps below haven't been tried on a real
account yet.

1. Create an Ubuntu server with the `VM.Standard.A1.Flex` shape and a public
   address.
2. Allow incoming TCP ports 80 and 443 in the server's security list, and in the
   firewall on the server itself.
3. At your domain provider, point two names at the server, such as
   `cafeq.example.com` and `cafeq-api.example.com`.
4. Install [Docker](https://docs.docker.com/engine/install/ubuntu/) and
   [Caddy](https://caddyserver.com/docs/install), which adds HTTPS.
5. Clone this repository on the server. Next to `docker-compose.yml`, create a
   file named `.env`:

   ```
   CAFEQ_DEMO=true
   CAFEQ_WEB_URL=https://cafeq.example.com
   CAFEQ_API_URL=https://cafeq-api.example.com
   CAFEQ_PROXIES=1
   ```

6. Put this in `/etc/caddy/Caddyfile`, then run `sudo systemctl reload caddy`:

   ```
   cafeq.example.com {
       reverse_proxy 127.0.0.1:3000
   }
   cafeq-api.example.com {
       reverse_proxy 127.0.0.1:3001
   }
   ```

7. Run `docker compose up --wait`. It makes its own secrets. To update later, run
   `git pull` and then the same command.
8. Do the checks below.

## Check it before you share it

1. Open the web address. A strip at the top says "Demo. Simulated payments,
   invented people."
2. Choose **Try the demo**, order as the student, find your code in the kitchen
   and hand it over at the counter.
3. Check that each visitor is counted separately. Run this at home, then at once
   from a phone's mobile data, with your own API address:

   ```bash
   curl -i -d role=cashier https://YOUR-API/demo/sign-in
   ```

   Look at `X-RateLimit-Remaining`. It should be 9 both times. If the second
   answer is 8, all visitors share one limit: raise `TRUSTED_PROXIES` by one and
   try again a minute later. In PowerShell, type `curl.exe` instead of `curl`.

To start again with fresh data:

- **Render:** delete `cafeq-db`, then sync the Blueprint.
- **Railway:** delete both databases and add new ones.
- **A server:** run `docker compose down -v`, then `docker compose up --wait`.
