// Runs the browser tests against a throwaway PostgreSQL, Redis and API.
// Everything after "npm run test:e2e --" goes to Playwright, except
// --no-build, which reuses the last builds, and --demo, which runs the tests
// of the public demo instead.
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const frontend = fileURLToPath(new URL("..", import.meta.url));
const backend = fileURLToPath(new URL("../../backend", import.meta.url));

const POSTGRES = "cafeq-e2e-postgres";
const REDIS = "cafeq-e2e-redis";
const password = randomBytes(16).toString("hex");

const args = process.argv.slice(2);
const build = !args.includes("--no-build");
const demo = args.includes("--demo");

// The API reads these before any .env file, and NODE_ENV=test makes it ignore
// that file, so a developer's own settings are never used.
const env = {
  ...process.env,
  PORT: "3501",
  DATABASE_URL: `postgresql://postgres:${password}@127.0.0.1:3502/cafeq`,
  REDIS_URL: "redis://127.0.0.1:3503",
  JWT_SECRET: randomBytes(32).toString("hex"),
  PGCRYPTO_KEY: randomBytes(32).toString("hex"),
  WEB_ORIGIN: "http://localhost:3500",
  PUBLIC_API_URL: "http://localhost:3501",
  MPESA_MODE: "simulate",
  SMS_MODE: "simulate",
  DEMO_MODE: String(demo),
  NEXT_PUBLIC_DEMO_MODE: String(demo),
  // Nothing listens here, so no message leaves the tests.
  SMTP_URL: "smtp://127.0.0.1:3504",
  NEXT_PUBLIC_API_URL: "http://localhost:3501",
};

const docker = (...command) =>
  execFileSync("docker", command, { stdio: ["ignore", "ignore", "pipe"] });

function node(cwd, command, extra = {}, stdio = "inherit") {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, command, {
      cwd,
      env: { ...env, ...extra },
      stdio,
    });
    child.on("error", reject);
    child.on("exit", (code) => resolve(code ?? 1));
  });
}

async function step(name, ...rest) {
  if ((await node(...rest)) !== 0) throw new Error(`${name} failed`);
}

function startContainers() {
  docker(
    "run", "-d", "--name", POSTGRES, "-p", "127.0.0.1:3502:5432",
    "-e", `POSTGRES_PASSWORD=${password}`, "-e", "POSTGRES_DB=cafeq",
    "postgres:16-alpine", "-c", "fsync=off",
  );
  docker("run", "-d", "--name", REDIS, "-p", "127.0.0.1:3503:6379", "redis:7-alpine");
}

// "rm -f" also succeeds when there is nothing to remove.
const removeContainers = () => docker("rm", "-f", "-v", POSTGRES, REDIS);

async function migrate() {
  for (let attempt = 1; ; attempt++) {
    try {
      // Over TCP, because the image first starts a server on a socket only.
      docker("exec", POSTGRES, "pg_isready", "-h", "127.0.0.1", "-U", "postgres");
      break;
    } catch (error) {
      if (attempt === 60) throw error;
      await sleep(1000);
    }
  }
  await step(
    "The migration",
    backend,
    ["node_modules/typeorm/cli-ts-node-commonjs.js", "migration:run", "-d", "src/db/data-source.ts"],
    { NODE_ENV: "test" },
    // It prints every query. Errors still show.
    ["ignore", "ignore", "inherit"],
  );
}

// Ctrl+C reaches the child processes too. This one stays to clean up.
process.on("SIGINT", () => {});

try {
  removeContainers();
  startContainers();
  const results = await Promise.allSettled([
    migrate(),
    build && step("The API build", backend, ["node_modules/@nestjs/cli/bin/nest.js", "build"]),
    build && step("The web app build", frontend, ["node_modules/next/dist/bin/next", "build"]),
  ]);
  const failed = results.find(({ status }) => status === "rejected");
  if (failed) throw failed.reason;

  process.exitCode = await node(frontend, [
    "node_modules/@playwright/test/cli.js",
    "test",
    ...args.filter((arg) => !["--no-build", "--demo"].includes(arg)),
  ]);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  removeContainers();
}
