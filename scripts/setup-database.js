// Creates the tables and the sample data, or only the tables for a demo. Safe
// to run again: it adds what is missing and leaves existing accounts, balances
// and orders alone.
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const backend = path.resolve(__dirname, '../backend');
const requireEnv = require(path.join(backend, 'load-env'));
const { Client } = require(path.join(backend, 'node_modules/pg'));

function run(...args) {
  const { status } = spawnSync(process.execPath, args, {
    cwd: backend,
    stdio: 'inherit',
  });
  if (status !== 0) throw new Error(`${args[0]} failed`);
}

/** seed.sql is written for psql, which puts the key in place of a variable. */
async function addStaff() {
  const file = path.resolve(__dirname, '../database/seed.sql');
  const client = new Client({ connectionString: requireEnv('DATABASE_URL') });
  const key = client.escapeLiteral(requireEnv('PGCRYPTO_KEY'));
  const sql = fs
    .readFileSync(file, 'utf8')
    .replaceAll(":'pgcrypto_key'", () => key);
  await client.connect();
  try {
    await client.query(sql);
  } finally {
    await client.end();
  }
  console.log('Seeded Admin and KitchenStaff.');
}

async function createTables() {
  const source = require(path.join(backend, 'dist/db/data-source')).default;
  await source.initialize();
  try {
    const done = await source.runMigrations();
    console.log(`Tables are ready. Migrations run: ${done.length}.`);
  } finally {
    await source.destroy();
  }
}

async function main() {
  await createTables();
  // The API adds the people and orders of a demo itself.
  if (process.env.DEMO_MODE === 'true') return;
  run('seed-test-users.js');
  await addStaff();
  run('seed-wallet.js', '--once');
  run('seed-active-menu.js', '--once');
}

main().catch((error) => {
  console.error(`Setup stopped: ${error.message}`);
  process.exitCode = 1;
});
