// Runs one scenario against a throwaway copy of CafeQ and checks the data.
// See README.md.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import {
  proveChecks,
  runChecks,
  unpaidOrders,
  waitUntilQuiet,
} from './checks.mjs';
import {
  computerLoad,
  logsOf,
  lostConnections,
  startMonitor,
} from './monitor.mjs';
import { summarise, writeReport } from './report.mjs';
import {
  IMAGE,
  NAMES,
  apiIsReady,
  buildImage,
  docker,
  redis,
  refuseRemoteDocker,
  removeStack,
  rows,
  runK6,
  seed,
  sql,
  startStack,
} from './stack.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** rate: menu readers a second. orders: online orders a second. */
const SIZES = {
  browse: {
    trial: { rate: 50, duration: 15, students: 50, dishes: 8, portions: 1000 },
    full: { rate: 200, duration: 120, students: 50, dishes: 8, portions: 1000 },
  },
  rush: {
    trial: { students: 100, dishes: 1, portions: 40 },
    full: { students: 500, dishes: 1, portions: 200 },
  },
  lunch: {
    trial: {
      rate: 10,
      orders: 2,
      duration: 30,
      students: 200,
      dishes: 8,
      portions: 5000,
    },
    full: {
      rate: 30,
      orders: 5,
      duration: 300,
      students: 1000,
      dishes: 8,
      portions: 5000,
    },
  },
};

const number = { type: 'string' };
const { values: flags, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    measured: { type: 'boolean', default: false },
    'prove-checks': { type: 'boolean', default: false },
    'reset-connections': { type: 'boolean', default: false },
    image: { type: 'string' },
    rate: number,
    orders: number,
    duration: number,
    students: number,
    dishes: number,
    portions: number,
  },
});
const [scenario] = positionals;
if (!SIZES[scenario] || positionals.length > 1) {
  console.error(
    `Usage: node load-tests/run.mjs ${Object.keys(SIZES).join('|')}`,
  );
  process.exit(2);
}
if (scenario === 'browse' && flags['prove-checks']) {
  console.error('--prove-checks needs orders to damage: use it with rush');
  process.exit(2);
}
const settings = { ...SIZES[scenario][flags.measured ? 'full' : 'trial'] };
for (const name of [
  'rate',
  'orders',
  'duration',
  'students',
  'dishes',
  'portions',
]) {
  if (flags[name] === undefined) continue;
  if (!(name in settings) || !/^[1-9]\d{0,5}$/.test(flags[name])) {
    console.error(
      `--${name} does not fit ${scenario}, or is not a whole number`,
    );
    process.exit(2);
  }
  settings[name] = Number(flags[name]);
}

const git = (...args) =>
  execFileSync('git', args, { cwd: HERE, encoding: 'utf8' }).trim();

/** Cuts every connection of the API, as when a network fails for a moment. */
function resetConnections() {
  sql(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity
       WHERE datname = 'cafeq' AND pid <> pg_backend_pid()
         AND application_name <> 'psql'`);
  redis('CLIENT', 'KILL', 'TYPE', 'normal', 'SKIPME', 'yes');
  console.log(`Cut all connections at ${new Date().toISOString()}`);
}

const SLOWEST = `
  SELECT round(100 * total_exec_time / SUM(total_exec_time) OVER ()) AS share,
         calls, round(mean_exec_time::numeric, 2) AS average, query
  FROM pg_stat_statements
  WHERE query NOT LIKE '%pg_stat_%'
  ORDER BY total_exec_time DESC LIMIT 6`;

async function main() {
  refuseRemoteDocker();
  const startedAt = new Date().toISOString();
  const folder = path.join(
    HERE,
    'results',
    `${startedAt.slice(0, 19).replaceAll(':', '-')}-${scenario}`,
  );
  fs.mkdirSync(folder, { recursive: true });

  if (!flags.image) {
    console.log('Building the API image');
    buildImage();
  }
  console.log('Starting PostgreSQL, Redis and the API');
  const env = await startStack(flags.image ?? IMAGE);
  const people = seed(env, settings);
  const dataFile = path.join(folder, 'data.json');
  fs.writeFileSync(dataFile, JSON.stringify({ settings, ...people }));
  const loadBefore = await computerLoad();

  console.log(`Running ${scenario} with ${JSON.stringify(settings)}`);
  sql('SELECT pg_stat_statements_reset();');
  const monitor = startMonitor();
  const running = runK6(scenario, folder);
  const cutting =
    flags['reset-connections'] && setInterval(resetConnections, 3000);
  const { code, output } = await running;
  clearInterval(cutting);
  const watched = monitor.stop();
  const queries = rows(SLOWEST);
  // The tokens are of no use after the run, but need not lie around either.
  fs.rmSync(dataFile);
  fs.writeFileSync(path.join(folder, 'k6.log'), output);
  if (code !== 0) {
    throw new Error(`k6 stopped with code ${code}:\n${output.slice(-2000)}`);
  }

  await waitUntilQuiet();
  const recovered =
    apiIsReady() &&
    docker([
      'inspect',
      '-f',
      '{{.RestartCount}} {{.State.Running}}',
      NAMES.api,
    ]).trim() === '0 true';
  fs.writeFileSync(path.join(folder, 'api.log'), logsOf(NAMES.api));

  const errors = output.split('\n').flatMap((line) => {
    const [json] = /\{"at":.*\}/.exec(line) ?? [];
    return json ? [JSON.parse(json)] : [];
  });
  const metrics = JSON.parse(fs.readFileSync(path.join(folder, 'k6.json')));
  const summary = summarise(metrics, errors, settings.dishes);
  summary.replies.cut = flags['reset-connections'];
  const run = {
    scenario,
    startedAt,
    measured: flags.measured,
    settings,
    commit:
      git('rev-parse', '--short', 'HEAD') +
      (git('status', '--porcelain', '--', '../backend')
        ? ' with changes'
        : '') +
      (flags.image ? `, image ${flags.image}` : ''),
    computer: `${os.cpus()[0].model.trim()}, ${os.cpus().length} threads, ${Math.round(os.totalmem() / 2 ** 30)} GB`,
    loadBefore,
    summary,
    monitor: watched,
    queries,
    errors,
    lost: [...watched.resets, ...lostConnections()],
    checks: runChecks(summary.replies),
    unpaid: unpaidOrders(),
    recovered,
  };
  const report = writeReport(run);
  fs.writeFileSync(path.join(folder, 'report.md'), report);
  fs.writeFileSync(path.join(folder, 'run.json'), JSON.stringify(run, null, 2));
  console.log(`\n${report}\nSaved in ${path.relative(process.cwd(), folder)}`);

  let failed = !recovered || run.checks.some(({ broken }) => broken.length);
  if (flags['prove-checks']) {
    console.log('\nDamaging the data on purpose, once for each check:');
    for (const { name, before, after } of proveChecks(summary.replies)) {
      const caught = before === 0 && after > 0;
      if (!caught) failed = true;
      console.log(
        `- ${caught ? 'caught' : 'MISSED'}: ${name} (${before} -> ${after})`,
      );
    }
  }
  return failed ? 1 : 0;
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    removeStack();
    process.exit(130);
  });
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  removeStack();
}
