// The throwaway copy of CafeQ under test. Everything runs in Docker on its own
// network, and nothing is read from .env.
import { spawn, spawnSync } from 'node:child_process';
import { createHmac, randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const NAME = 'cafeq-load';
export const NAMES = {
  api: `${NAME}-api`,
  db: `${NAME}-db`,
  redis: `${NAME}-redis`,
  mail: `${NAME}-mail`,
  k6: `${NAME}-k6`,
};
export const IMAGE = `${NAME}-api`;
export const PORTS = { db: 3410, redis: 3411 };
const K6_IMAGE = 'grafana/k6:2.4.0';

// Like docker-compose.yml, plus a record of which queries take the time.
const POSTGRES = 'postgres:16.16-alpine3.25';
const REDIS = 'redis:7.4.12-alpine3.22';
const MAIL = 'axllent/mailpit:v1.35.1';

export function docker(
  args,
  { input, env, allowFailure = false, withErrors = false } = {},
) {
  const { status, stdout, stderr, error } = spawnSync('docker', args, {
    input,
    env: { ...process.env, ...env },
    encoding: 'utf8',
    maxBuffer: 1 << 28,
  });
  if (error) throw error;
  if (status !== 0 && !allowFailure) {
    throw new Error(`docker ${args[0]} failed: ${stderr.trim()}`);
  }
  return withErrors ? stdout + stderr : stdout;
}

/** Docker can be set to control another machine. */
export function refuseRemoteDocker() {
  const address =
    process.env.DOCKER_HOST ||
    docker([
      'context',
      'inspect',
      '--format',
      '{{.Endpoints.docker.Host}}',
    ]).trim();
  if (!/^(npipe|unix):\/\//.test(address)) {
    throw new Error(`Refused: Docker is not on this computer (${address})`);
  }
}

export function sql(text) {
  return docker(
    ['exec', '-i', NAMES.db]
      .concat(['psql', '-U', 'postgres', '-d', 'cafeq'])
      .concat(['-qAt', '-v', 'ON_ERROR_STOP=1']),
    { input: text },
  ).trim();
}

/** Runs one SELECT and returns its rows as objects. */
export const rows = (select) =>
  JSON.parse(sql(`SELECT COALESCE(json_agg(r), '[]') FROM (${select}) r;`));

export const redis = (...args) =>
  docker(['exec', NAMES.redis, 'redis-cli', ...args]).trim();

export function buildImage() {
  const file = `${ROOT}backend/Dockerfile`;
  docker(['build', '-q', '-t', IMAGE, '-f', file, ROOT]);
}

export function removeStack() {
  docker(['rm', '-fv', ...Object.values(NAMES)], { allowFailure: true });
  docker(['network', 'rm', NAME], { allowFailure: true });
}

async function until(what, check, seconds = 60) {
  const deadline = Date.now() + seconds * 1000;
  while (Date.now() < deadline) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`${what} did not start within ${seconds} seconds`);
}

const answers = (container, ...command) => {
  const { status } = spawnSync('docker', ['exec', container, ...command]);
  return status === 0;
};

/** Is the API able to serve, with its database and Redis? */
export const apiIsReady = () =>
  answers(
    NAMES.api,
    'wget',
    '-qO',
    '/dev/null',
    'http://127.0.0.1:3001/health/ready',
  );

export async function startStack(image) {
  removeStack();
  const password = randomBytes(16).toString('hex');
  const env = {
    POSTGRES_PASSWORD: password,
    DATABASE_URL: `postgresql://postgres:${password}@${NAMES.db}:5432/cafeq`,
    REDIS_URL: `redis://${NAMES.redis}:6379`,
    JWT_SECRET: randomBytes(32).toString('hex'),
    PGCRYPTO_KEY: randomBytes(32).toString('hex'),
    SMTP_URL: `smtp://${NAMES.mail}:1025`,
    WEB_ORIGIN: 'http://localhost:3000',
    MPESA_MODE: 'simulate',
    SMS_MODE: 'simulate',
  };
  // Only the names are on the command line; Docker reads the values.
  const pass = (...names) => names.flatMap((name) => ['-e', name]);
  const start = (name, args) =>
    docker(['run', '-d', '--name', name, '--network', NAME, ...args], { env });

  docker(['network', 'create', NAME]);
  start(NAMES.db, [
    ...pass('POSTGRES_PASSWORD'),
    ...['-e', 'POSTGRES_DB=cafeq'],
    ...['-p', `127.0.0.1:${PORTS.db}:5432`],
    POSTGRES,
    ...['-c', 'shared_preload_libraries=pg_stat_statements'],
  ]);
  start(NAMES.redis, ['-p', `127.0.0.1:${PORTS.redis}:6379`, REDIS]);
  start(NAMES.mail, [MAIL]);
  await until('PostgreSQL', () =>
    answers(NAMES.db, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres'),
  );

  const settings = pass(
    ...Object.keys(env).filter((name) => name !== 'POSTGRES_PASSWORD'),
  );
  docker(
    ['run', '--rm', '--network', NAME, ...settings, image, 'node']
      .concat(['node_modules/typeorm/cli.js', 'migration:run'])
      .concat(['-d', 'dist/db/data-source.js']),
    { env },
  );
  sql('CREATE EXTENSION pg_stat_statements;');
  start(NAMES.api, ['--init', ...settings, image]);
  await until('The API', apiIsReady);
  return env;
}

/** Adds the people and the menu. Returns what k6 needs to act for them. */
export function seed(env, { students, dishes, portions }) {
  sql(`
    INSERT INTO users (email, password_hash, role, full_name, phone_number)
    SELECT 'student' || n || '@load.test', 'none', 'Student',
           pgp_sym_encrypt('Student ' || n, '${env.PGCRYPTO_KEY}'),
           pgp_sym_encrypt('0700000000', '${env.PGCRYPTO_KEY}')
    FROM generate_series(1, ${students}) n;
    INSERT INTO students (id, student_number)
    SELECT id, 'L' || substring(email FROM '\\d+') FROM users;
    INSERT INTO wallets (user_id, balance) SELECT id, 100000 FROM users;
    INSERT INTO wallet_entries (user_id, amount, idempotency_key)
    SELECT user_id, balance, 'opening:' || user_id FROM wallets;

    INSERT INTO users (email, password_hash, role, full_name)
    SELECT lower(role) || '@load.test', 'none', role,
           pgp_sym_encrypt(role, '${env.PGCRYPTO_KEY}')
    FROM unnest(ARRAY['Cashier', 'ServingStaff', 'KitchenStaff']) role;
    INSERT INTO cashiers (id) SELECT id FROM users WHERE role = 'Cashier';

    WITH menu AS (
      INSERT INTO menus (publish_date, is_active)
      VALUES (CURRENT_DATE, true) RETURNING id)
    INSERT INTO dishes (menu_id, name, price, prepared_quantity)
    SELECT id, 'Dish ' || n, 100 + n * 10, ${portions}
    FROM menu, generate_series(1, ${dishes}) n;
    ANALYZE;`);

  const people = rows('SELECT id, email, role FROM users ORDER BY email');
  const tokenOf = ({ id, email, role }) =>
    signToken({ sub: id, email, role }, env.JWT_SECRET);
  const one = (role) => tokenOf(people.find((person) => person.role === role));
  return {
    students: people
      .filter(({ role }) => role === 'Student')
      .map((person) => ({ token: tokenOf(person) })),
    staff: {
      cashier: one('Cashier'),
      serving: one('ServingStaff'),
      kitchen: one('KitchenStaff'),
    },
    dishes: rows('SELECT id, name FROM dishes ORDER BY name'),
  };
}

/** Sign-in allows 10 attempts a minute, so the tokens are made here. */
function signToken(payload, secret) {
  const encode = (value) =>
    Buffer.from(JSON.stringify(value)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const body = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({
    ...payload,
    iat: now,
    exp: now + 6 * 3600,
  })}`;
  return `${body}.${createHmac('sha256', secret).update(body).digest('base64url')}`;
}

/** Runs a scenario. Its console output holds one line for each error. */
export function runK6(scenario, folder) {
  const scripts = fileURLToPath(new URL('k6', import.meta.url));
  // On Linux the container could not write to the folder otherwise.
  const user = process.getuid
    ? ['--user', `${process.getuid()}:${process.getgid()}`]
    : [];
  const args = ['run', '--rm', '--name', NAMES.k6, '--network', NAME, ...user]
    .concat(['-e', 'K6_NO_USAGE_REPORT=true'])
    .concat(['-v', `${scripts}:/scripts:ro`, '-v', `${folder}:/run-data`])
    .concat([K6_IMAGE, 'run', '--quiet', '--log-format', 'raw'])
    .concat([`/scripts/${scenario}.js`]);
  return new Promise((resolve, reject) => {
    const child = spawn('docker', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    child.stdout.on('data', (chunk) => (output += chunk));
    child.stderr.on('data', (chunk) => (output += chunk));
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, output }));
  });
}
