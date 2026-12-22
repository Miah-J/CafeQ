import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity('payments')
export class Payment {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'order_id', type: 'uuid', nullable: true })
  orderId: string | null;

  @Column({ name: 'user_id', type: 'uuid', nullable: true })
  userId: string | null;

  @Column({ type: 'decimal', precision: 10, scale: 2 })
  amount: number;

  @Column()
  method: string; // MPESA, CARD, WALLET

  @Column({ default: 'PENDING' })
  status: string; // PENDING, COMPLETED, FAILED, REFUNDED

  @Column({
    name: 'transaction_reference',
    type: 'varchar',
    length: 100,
    nullable: true,
  })
  transactionReference: string | null;

  /** Order money, a wallet top-up, or money given back. */
  @Column({ type: 'varchar', length: 20, default: 'ORDER' })
  kind: string; // ORDER, TOPUP, REFUND

  /** Daraja's id for the prompt. Never sent to clients. */
  @Column({
    name: 'checkout_request_id',
    type: 'varchar',
    length: 100,
    nullable: true,
    unique: true,
  })
  checkoutRequestId: string | null;

  /** As reported by the callback, which is not proof of payment. */
  @Column({
    name: 'receipt_number',
    type: 'varchar',
    length: 50,
    nullable: true,
  })
  receiptNumber: string | null;

  @Column({
    name: 'failure_reason',
    type: 'varchar',
    length: 255,
    nullable: true,
  })
  failureReason: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamp with time zone' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamp with time zone' })
  updatedAt: Date;
}
