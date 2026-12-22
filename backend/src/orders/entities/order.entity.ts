import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  OneToMany,
  OneToOne,
} from 'typeorm';
import { OrderItem } from './order-item.entity';
import { ReferenceNumber } from './reference-number.entity';

@Entity('orders')
export class Order {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'user_id', type: 'uuid', nullable: true })
  userId: string | null;

  /** The cashier who rang up a counter order; null when ordered online. */
  @Column({ name: 'placed_by', type: 'uuid', nullable: true })
  placedBy: string | null;

  @Column({ type: 'decimal', name: 'total_amount', precision: 10, scale: 2 })
  totalAmount: number;

  @Column({ default: 'PENDING' })
  status: string; // PENDING, CONFIRMED, PARTIALLY_COLLECTED, COLLECTED, REFUNDED

  @Column({ name: 'points_redeemed', type: 'integer', default: 0 })
  pointsRedeemed: number;

  @OneToMany(() => OrderItem, (item) => item.order, { cascade: true })
  items: OrderItem[];

  @OneToOne(() => ReferenceNumber, (ref) => ref.order)
  referenceNumber: ReferenceNumber;

  @CreateDateColumn({ name: 'created_at', type: 'timestamp with time zone' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamp with time zone' })
  updatedAt: Date;
}
