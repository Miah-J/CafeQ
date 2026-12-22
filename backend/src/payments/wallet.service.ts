import { BadRequestException, Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';

export class InsufficientFundsError extends BadRequestException {
  constructor() {
    super('Your wallet balance is too low');
  }
}

/**
 * The only code that changes a wallet. Every change is also an entry in
 * wallet_entries, so a balance is always the sum of its entries.
 *
 * Each change carries a key that names its cause, such as "refund:<order>".
 * A key that was already used does nothing.
 */
@Injectable()
export class WalletService {
  async credit(
    manager: EntityManager,
    userId: string,
    amount: number,
    key: string,
  ): Promise<void> {
    await this.apply(manager, userId, amount, amount, key);
  }

  async debit(
    manager: EntityManager,
    userId: string,
    amount: number,
    key: string,
  ): Promise<void> {
    await this.apply(manager, userId, amount, -amount, key);
  }

  /** Reads the balance and holds it until the transaction ends. */
  async lockBalance(manager: EntityManager, userId: string): Promise<number> {
    await manager.query(
      'INSERT INTO wallets (user_id) VALUES ($1) ON CONFLICT DO NOTHING',
      [userId],
    );
    const [wallet] = await manager.query<Array<{ balance: string }>>(
      'SELECT balance FROM wallets WHERE user_id = $1 FOR UPDATE',
      [userId],
    );
    return Number(wallet.balance);
  }

  private async apply(
    manager: EntityManager,
    userId: string,
    amount: number,
    change: number,
    key: string,
  ): Promise<void> {
    if (!(amount > 0)) throw new Error(`Invalid wallet amount ${amount}`);

    const balance = await this.lockBalance(manager, userId);
    const used = await manager.query<object[]>(
      'SELECT 1 FROM wallet_entries WHERE idempotency_key = $1',
      [key],
    );
    if (used.length > 0) return;
    if (balance + change < 0) throw new InsufficientFundsError();

    await manager.query(
      `UPDATE wallets SET balance = balance + $2, updated_at = NOW()
       WHERE user_id = $1`,
      [userId, change],
    );
    await manager.query(
      `INSERT INTO wallet_entries (user_id, amount, idempotency_key)
       VALUES ($1, $2, $3)`,
      [userId, change, key],
    );
  }
}
