import { MigrationInterface, QueryRunner } from 'typeorm';

/** Every new order counts the portions already ordered of each dish. */
export class OrderItemsDishIndex1797960000007 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'CREATE INDEX idx_order_items_dish ON order_items(dish_id)',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX idx_order_items_dish');
  }
}
