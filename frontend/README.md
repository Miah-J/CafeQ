# CafeQ web app

The pages for students, the kitchen, the counter, the till and admins. Built with
Next.js 16, React 19, CSS Modules and Tailwind CSS 4. To set up the whole project,
follow the [main README](../README.md#run-it-locally).

## Run it

Start the API first, then:

```bash
npm install
npm run dev
```

Open http://localhost:3000. The app looks for the API at `http://localhost:3001`. To use
another address, set `NEXT_PUBLIC_API_URL` before you start or build the app.

| Command | Does |
|---|---|
| `npm run dev` | Starts the app and reloads it as you edit |
| `npm run build` | Builds the app for production |
| `npm start` | Serves the last build |
| `npm run lint` | Checks the code with ESLint |
| `npm run test:e2e` | Runs the browser tests |

## Browser tests

The tests in `e2e/` use Playwright to click through the app against the real API, with
PostgreSQL and Redis in Docker and simulated M-Pesa. You need Docker running, the
backend's packages installed, and a browser for Playwright:

```bash
npm install --prefix ../backend
npx playwright install --only-shell chromium
npm run test:e2e
```

Each run builds both apps, starts its own containers and removes them at the end. It
uses ports 3500 to 3503 and ignores your `.env`. Options after `--` go to Playwright:

```bash
npm run test:e2e -- --no-build          # reuse the last builds
npm run test:e2e -- ordering            # only e2e/ordering.spec.ts
npx playwright show-report              # open the last report
```

A failed test keeps a trace, which the report can replay step by step. The tests leave a
build that points at their own API, so run `npm run build` again before `npm start`.

| File | Covers |
|---|---|
| `ordering.spec.ts` | Sign-in, split payments, declined payments and the last portion |
| `staff.spec.ts` | Kitchen, counter and till |
| `admin.spec.ts` | Menus and refunds |
| `access.spec.ts` | Pages closed to other roles and to visitors |
| `accessibility.spec.ts` | WCAG A and AA rules that axe can check, on phone and desktop |

## Folders

- `src/app/` has one folder per page.
- `src/components/` has the parts that pages share.
- `src/lib/` has the API client, session, cart and live updates.
- `public/photos/` has the dish photos. See the [credits](public/photos/CREDITS.md).
