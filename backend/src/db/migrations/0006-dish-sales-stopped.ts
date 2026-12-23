import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * "Sold out" meant both "none left" and "staff stopped selling it". Dishes
 * that are sold out with portions left must have been stopped by staff.
 */
export class DishSalesStopped1797960000006 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE dishes
         ADD COLUMN sales_stopped BOOLEAN NOT NULL DEFAULT false`,
    );
    await queryRunner.query(`
      UPDATE dishes SET sales_stopped = true
      WHERE is_sold_out AND prepared_quantity > (
        SELECT COALESCE(SUM(item.quantity), 0)
        FROM order_items item JOIN orders o ON o.id = item.order_id
        WHERE item.dish_id = dishes.id AND item.status <> 'REFUNDED'
          AND o.status IN ('PENDING', 'CONFIRMED', 'PARTIALLY_COLLECTED',
                           'COLLECTED', 'PARTIALLY_REFUNDED'))`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE dishes DROP COLUMN sales_stopped');
  }
}
