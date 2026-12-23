// Writes random secrets for a local copy of CafeQ, once. docker-compose.yml
// keeps them in a volume, so every copy has its own and none is in the code.
const { randomBytes } = require('crypto');
const fs = require('fs');
const path = require('path');

const folder = process.argv[2];
if (!folder) throw new Error('Usage: node create-secrets.js <folder>');

/** Keeps the value from an earlier run, if there is one. */
function secret(name) {
  const file = path.join(folder, name);
  if (!fs.existsSync(file)) {
    // Renamed into place, so a run that is cut short leaves no half file.
    fs.writeFileSync(`${file}.new`, randomBytes(32).toString('hex'), {
      mode: 0o600,
    });
    fs.renameSync(`${file}.new`, file);
    console.log(`Created ${name}`);
  }
  return fs.readFileSync(file, 'utf8');
}

const settings = {
  DATABASE_URL: `postgresql://postgres:${secret('postgres_password')}@db:5432/cafeq`,
  JWT_SECRET: secret('jwt_secret'),
  PGCRYPTO_KEY: secret('pgcrypto_key'),
};
const lines = Object.entries(settings).map(([key, value]) => `${key}=${value}\n`);
fs.writeFileSync(path.join(folder, 'api.env'), lines.join(''), { mode: 0o600 });
console.log('Secrets are ready.');
