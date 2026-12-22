// backend/seed-wallet.js
const { Client } = require('pg');
const requireEnv = require('./load-env');

const client = new Client({
  connectionString: requireEnv('DATABASE_URL'),
});

async function main() {
  await client.connect();

  try {
    const userRes = await client.query(
      `SELECT id FROM users WHERE email = $1`,
      ['student@strathmore.edu']
    );

    if (userRes.rows.length === 0) {
      console.error('Student user not found');
      await client.end();
      return;
    }

    const userId = userRes.rows[0].id;
    // A balance is the sum of its entries, so the difference is recorded too.
    await client.query(
      `WITH before AS (
         SELECT COALESCE(
           (SELECT balance FROM wallets WHERE user_id = $1), 0) AS balance
       ), entry AS (
         INSERT INTO wallet_entries (user_id, amount, idempotency_key)
         SELECT $1, $2::numeric - balance, 'seed:' || uuid_generate_v4()
         FROM before WHERE balance <> $2::numeric
       )
       INSERT INTO wallets (user_id, balance) VALUES ($1, $2::numeric)
       ON CONFLICT (user_id) DO UPDATE SET balance = EXCLUDED.balance`,
      [userId, 5000]
    );

    console.log('Successfully set student wallet balance to KES 5000.00');
  } catch (err) {
    console.error('Error seeding wallet:', err);
  } finally {
    await client.end();
  }
}

main().catch(err => {
  console.error(err);
  client.end();
});
