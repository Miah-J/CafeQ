import { readFileSync } from 'fs';
import { join } from 'path';
import { DataSource } from 'typeorm';
import { migrations } from '../../src/db/migrations';
import { DishSalesStopped1797960000006 } from '../../src/db/migrations/0006-dish-sales-stopped';
import { createDatabase, migrate } from './harness';

describe('migrations', () => {
  it('build the schema once and then change nothing', async () => {
    const url = await createDatabase();
    expect(await migrate(url)).not.toHaveLength(0);

    const db = await new DataSource({ type: 'postgres', url }).initialize();
    const rows = await db.query<Array<{ tablename: string }>>(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public'`,
    );
    expect(rows.map((r) => r.tablename)).toEqual(
      expect.arrayContaining([
        'users',
        'payments',
        'loyalty_transactions',
        'audit_logs',
      ]),
    );
    expect(await db.query('SELECT 1 FROM academic_events')).toHaveLength(0);
    await db.destroy();

    expect(await migrate(url)).toEqual([]);
  });

  it('index order items by dish, which every new order looks up', async () => {
    const url = await createDatabase();
    await migrate(url);
    const db = await new DataSource({ type: 'postgres', url }).initialize();
    const indexes = await db.query<object[]>(
      `SELECT 1 FROM pg_indexes
       WHERE tablename = 'order_items' AND indexdef LIKE '%(dish_id%'`,
    );
    await db.destroy();
    expect(indexes).toHaveLength(1);
  });

  it('adopt a database that was created from schema.sql', async () => {
    const url = await createDatabase();
    const db = await new DataSource({ type: 'postgres', url }).initialize();
    for (const file of ['schema.sql', 'migrations.sql']) {
      await db.query(
        readFileSync(join(__dirname, '../../../database', file), 'utf8'),
      );
    }
    await db.query(
      `INSERT INTO users (email, password_hash, role, full_name)
       VALUES ('kept@strathmore.edu', 'x', 'Student', 'x')`,
    );
    await db.query(
      'INSERT INTO wallets (user_id, balance) SELECT id, 75.5 FROM users',
    );
    await db.query(
      `INSERT INTO payments (amount, method, status, transaction_reference)
       VALUES (1, 'MPESA', 'PENDING', 'ws_CO_1'), (2, 'MPESA', 'FAILED', 'ws_CO_1'),
              (3, 'WALLET', 'COMPLETED', 'REFUND_CREDIT_1'),
              (4, 'MPESA', 'COMPLETED', 'SLK4H7R2QX')`,
    );

    expect(await migrate(url)).toContain('Baseline1797960000001');
    expect(await db.query('SELECT email FROM users')).toEqual([
      { email: 'kept@strathmore.edu' },
    ]);
    expect(
      await db.query('SELECT amount, idempotency_key FROM wallet_entries'),
    ).toEqual([
      {
        amount: '75.50',
        idempotency_key: expect.stringMatching(/^opening:/) as string,
      },
    ]);
    const payments = await db.query<object[]>(
      `SELECT kind, transaction_reference AS reference FROM payments
       ORDER BY amount`,
    );
    expect(payments).toEqual([
      { kind: 'TOPUP', reference: null },
      { kind: 'TOPUP', reference: null },
      { kind: 'REFUND', reference: 'REFUND_CREDIT_1' },
      { kind: 'TOPUP', reference: 'SLK4H7R2QX' },
    ]);
    // A repeated simulated id stays on one row, or the index could not exist.
    expect(
      await db.query(
        'SELECT checkout_request_id AS id FROM payments WHERE checkout_request_id IS NOT NULL',
      ),
    ).toEqual([{ id: 'ws_CO_1' }]);
    await db.destroy();
  });

  it('keeps old dishes off sale only where staff had stopped them', async () => {
    const db = new DataSource({
      type: 'postgres',
      url: await createDatabase(),
      migrations: migrations.slice(0, 5),
    });
    await db.initialize();
    try {
      await db.runMigrations();
      await db.query(`
        WITH menu AS (
          INSERT INTO menus (publish_date) VALUES ('2026-01-15') RETURNING id)
        INSERT INTO dishes (menu_id, name, price, prepared_quantity, is_sold_out)
        SELECT id, name, 100, prepared, sold_out FROM menu, (VALUES
          ('stopped', 5, true), ('sold', 0, true), ('open', 5, false)
        ) AS dish (name, prepared, sold_out)`);
      const runner = db.createQueryRunner();
      await new DishSalesStopped1797960000006().up(runner);
      await runner.release();
      expect(
        await db.query('SELECT name FROM dishes WHERE sales_stopped'),
      ).toEqual([{ name: 'stopped' }]);
    } finally {
      await db.destroy();
    }
  });
});
