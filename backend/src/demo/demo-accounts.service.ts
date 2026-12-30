import { Injectable } from '@nestjs/common';
import { randomBytes, randomInt } from 'crypto';
import { DataSource } from 'typeorm';
import { AuthService } from '../auth/auth.service';
import { WalletService } from '../payments/wallet.service';
import { UsersService } from '../users/users.service';
import { DemoDataService } from './demo-data.service';
import {
  NO_PHONE,
  sampleName,
  STAFF,
  staffEmail,
  StaffName,
  VISITOR_DOMAIN,
} from './sample-people';

export const ROLES = [
  'student',
  'cashier',
  'kitchen',
  'counter',
  'admin',
] as const;
export type DemoRole = (typeof ROLES)[number];

const WALLET = 1000;
const POINTS = 120;

@Injectable()
export class DemoAccountsService {
  constructor(
    private readonly db: DataSource,
    private readonly auth: AuthService,
    private readonly users: UsersService,
    private readonly wallet: WalletService,
    private readonly data: DemoDataService,
  ) {}

  async signIn(role: DemoRole) {
    const arrived = this.data.visitorArrived();
    if (role === 'student') return this.auth.startSession(await this.visitor());
    await arrived;
    return this.auth.startSession(await this.staff(role));
  }

  /** Staff share an account, as they share the screens they work at. */
  private async staff(name: StaffName) {
    const user = await this.users.findByEmail(staffEmail(name));
    if (!user) throw new Error(`The demo has no ${STAFF[name].role} account`);
    return user;
  }

  /** Every student is a new account, so visitors never see each other's orders. */
  private async visitor() {
    const id = randomBytes(5).toString('hex');
    const user = await this.users.createUser({
      email: `${id}@${VISITOR_DOMAIN}`,
      // No password has this hash, so nobody can sign in with one.
      passwordHash: 'none',
      role: 'Student',
      fullName: sampleName(randomInt(80)),
      phoneNumber: NO_PHONE,
      studentNumber: `V-${id}`,
    });
    await this.db.transaction(async (manager) => {
      await this.wallet.credit(
        manager,
        user.id,
        WALLET,
        `demo-start:${user.id}`,
      );
      await manager.query(
        `WITH account AS (
           INSERT INTO loyalty_accounts (student_id, points_balance)
           VALUES ($1, $2) RETURNING id
         )
         INSERT INTO loyalty_transactions (loyalty_account_id, amount,
                                           transaction_type, reference_id)
         SELECT id, $2, 'EARN', 'demo-start' FROM account`,
        [user.id, POINTS],
      );
    });
    return user;
  }
}
