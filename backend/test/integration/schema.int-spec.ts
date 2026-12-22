import { readFileSync } from 'fs';
import { join } from 'path';
import { DataSource } from 'typeorm';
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

    expect(await migrate(url)).toContain('Baseline1797960000001');
    expect(await db.query('SELECT email FROM users')).toEqual([
      { email: 'kept@strathmore.edu' },
    ]);
    await db.destroy();
  });
});
