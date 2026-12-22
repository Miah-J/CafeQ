import { MigrationInterface, QueryRunner } from 'typeorm';

/** Marks orders rung up by a cashier, including those for a student. */
export class OrderPlacedBy1797960000002 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE orders ADD COLUMN placed_by UUID
       REFERENCES users(id) ON DELETE SET NULL`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE orders DROP COLUMN placed_by');
  }
}
