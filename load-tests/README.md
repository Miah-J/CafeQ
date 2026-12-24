# Load tests

These put CafeQ under the load of a busy lunch, then check that no portion was sold twice and no
shilling was lost.

## Run them

You need Node.js 22, Docker, and a computer with little else running.

```bash
node load-tests/run.mjs browse   # many people read the live menu
node load-tests/run.mjs rush     # everyone orders one limited dish at once, then pays
node load-tests/run.mjs lunch    # a steady mix of browsing, orders, kitchen and counter
```

Each command builds the production image of the API and starts it with its own empty PostgreSQL and
Redis. It adds sample people and dishes, runs the scenario with [k6](https://k6.io), checks the data,
prints a report and removes everything it started. The report is also saved in `load-tests/results`.
The command fails if a data check fails or the API is not ready afterwards.

| Option | Meaning |
|---|---|
| `--measured` | The full size. Without it a run is a short trial, and its numbers are not worth quoting |
| `--students 300 --portions 120` | Other sizes. Also `--dishes`, and for some scenarios `--rate` (menu readers a second), `--orders` (online orders a second) and `--duration` (seconds) |
| `--prove-checks` | Afterwards damages the data once for each check, to show that the check notices. Use it with `rush`, which covers them all |
| `--reset-connections` | Cuts all database and Redis connections every 3 seconds during the run. Some requests then fail, and `checks.mjs` says what is allowed |
| `--image name` | Tests an image you built yourself |

## What it can reach

Only its own containers, whose names start with `cafeq-load-`. It never reads `.env`. It refuses an
address that is not local, and refuses to run when Docker controls another computer. Payments are
simulated, and texts go to a throwaway inbox. PostgreSQL and Redis also listen on ports 3410 and 3411
of this computer, so one run at a time.

## Reading a report

- **Sold out** is a correct answer. It has its own row and is not an error.
- **p50, p95, p99**: half, 95% and 99% of the replies were at least this fast.
- **Per second** counts from the first reply to the last, without the warm-up.
- **Lost connections** come from three places: what the API logged, what PostgreSQL logged (`db`), and
  a connection from this computer to a published port (`port to`). If only the last one breaks, look at
  Docker's port forwarding and not at the app.
- k6 runs on the same computer as the API and takes part of its processor. The report says how busy
  the computer was before the run.

## What it leaves out

- Sign-in. It allows 10 attempts a minute for each address, so the tests sign their own tokens.
- Live updates over WebSocket, photos and the web app.
- Real M-Pesa. The simulation approves every payment after 3 seconds.

## Find your way

| File | Holds |
|---|---|
| `run.mjs` | The command, and the size of each scenario |
| `k6/` | The three scenarios, and in `lib.js` what one person does |
| `stack.mjs` | The throwaway containers and sample data |
| `checks.mjs` | The rules for the data, each with a way to break it |
| `monitor.mjs`, `report.mjs` | Processor, memory, connections, and the report |
