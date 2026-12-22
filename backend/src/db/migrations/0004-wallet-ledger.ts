import { MigrationInterface, QueryRunner } from 'typeorm';

export class WalletLedger1797960000004 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE wallet_entries (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        amount DECIMAL(10, 2) NOT NULL CHECK (amount <> 0),
        idempotency_key VARCHAR(100) NOT NULL UNIQUE,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`);
    await queryRunner.query(
      'CREATE INDEX idx_wallet_entries_user ON wallet_entries(user_id)',
    );
    await queryRunner.query(`
      INSERT INTO wallet_entries (user_id, amount, idempotency_key)
      SELECT user_id, balance, 'opening:' || user_id
      FROM wallets WHERE balance <> 0`);
    await queryRunner.query(`
      ALTER TABLE wallets
        ADD CONSTRAINT wallets_balance_check CHECK (balance >= 0)`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE wallets DROP CONSTRAINT wallets_balance_check',
    );
    await queryRunner.query('DROP TABLE wallet_entries');
  }
}
