import { MigrationInterface, QueryRunner } from 'typeorm';

export class PaymentSettlement1797960000003 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE payments
        ADD COLUMN checkout_request_id VARCHAR(100),
        ADD COLUMN receipt_number VARCHAR(50),
        ADD COLUMN kind VARCHAR(20) NOT NULL DEFAULT 'ORDER'`);
    await queryRunner.query(`
      UPDATE payments SET kind = CASE
        WHEN transaction_reference LIKE 'REFUND\\_CREDIT\\_%'
          OR transaction_reference LIKE 'B2C\\_%'
          OR transaction_reference LIKE 'CASH\\_REFUND\\_%' THEN 'REFUND'
        WHEN order_id IS NULL THEN 'TOPUP'
        ELSE 'ORDER' END`);
    // Checkout ids used to share this column with receipts. Simulated ids were
    // timestamps and could repeat, so only the first row of each keeps its id.
    await queryRunner.query(`
      UPDATE payments p SET checkout_request_id = p.transaction_reference
      FROM (
        SELECT DISTINCT ON (transaction_reference) id FROM payments
        WHERE transaction_reference LIKE 'ws\\_CO%'
        ORDER BY transaction_reference, created_at
      ) first
      WHERE p.id = first.id`);
    await queryRunner.query(`
      UPDATE payments SET transaction_reference = NULL
      WHERE transaction_reference LIKE 'ws\\_CO%'`);
    await queryRunner.query(`
      ALTER TABLE payments
        ADD CONSTRAINT payments_checkout_request_id_key
          UNIQUE (checkout_request_id),
        ADD CONSTRAINT payments_kind_check
          CHECK (kind IN ('ORDER', 'TOPUP', 'REFUND'))`);
    await queryRunner.query(
      'CREATE INDEX idx_payments_order ON payments(order_id)',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX idx_payments_order');
    await queryRunner.query(`
      ALTER TABLE payments
        DROP COLUMN kind,
        DROP COLUMN receipt_number,
        DROP COLUMN checkout_request_id`);
  }
}
