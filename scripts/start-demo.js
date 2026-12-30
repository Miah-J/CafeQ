// Creates missing tables, then starts the API in the same process. Free hosts
// have no separate step for the tables and little processor time to start with.
const path = require('path');

const dist = path.resolve(__dirname, '../backend/dist');
// Render knows this address only after it has created the service.
process.env.PUBLIC_API_URL ||= process.env.RENDER_EXTERNAL_URL;

async function start() {
  const source = require(path.join(dist, 'db/data-source')).default;
  await source.initialize();
  try {
    const done = await source.runMigrations();
    console.log(`Tables are ready. Migrations run: ${done.length}.`);
  } finally {
    await source.destroy();
  }
  require(path.join(dist, 'main'));
}

start().catch((error) => {
  console.error(`The demo did not start: ${error.message}`);
  process.exit(1);
});
