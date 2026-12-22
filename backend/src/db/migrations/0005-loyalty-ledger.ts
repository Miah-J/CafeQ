import { MigrationInterface, QueryRunner } from 'typeorm';

/** Collecting an order credited points without a line in the history. */
export class LoyaltyLedger1797960000005 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      creditFunction(`
        INSERT INTO loyalty_transactions
          (loyalty_account_id, amount, transaction_type, reference_id)
        VALUES (account_id, points, 'EARN', NEW.id);`),
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(creditFunction(''));
  }
}

const creditFunction = (addEntry: string) => `
  CREATE OR REPLACE FUNCTION credit_loyalty_points() RETURNS TRIGGER AS $$
  DECLARE
    points INTEGER := FLOOR(NEW.total_amount / 10);
    account_id UUID;
  BEGIN
    IF NEW.status = 'COLLECTED' AND OLD.status <> 'COLLECTED' AND points > 0
       AND EXISTS (SELECT 1 FROM students WHERE id = NEW.user_id) THEN
      INSERT INTO loyalty_accounts AS account (student_id, points_balance)
      VALUES (NEW.user_id, points)
      ON CONFLICT (student_id) DO UPDATE
        SET points_balance = account.points_balance + points,
            updated_at = CURRENT_TIMESTAMP
      RETURNING id INTO account_id;
      ${addEntry}
    END IF;
    RETURN NEW;
  END;
  $$ LANGUAGE plpgsql`;
