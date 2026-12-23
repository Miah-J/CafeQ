import { randomBytes, randomUUID } from 'crypto';
import { Agent } from 'http';
import { JwtService } from '@nestjs/jwt';
import { NestExpressApplication } from '@nestjs/platform-express';
import { SchedulerRegistry } from '@nestjs/schedule';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import type Redis from 'ioredis';
import type { SendMailOptions } from 'nodemailer';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';
import { EmailService } from '../../src/auth/email.service';
import { migrations } from '../../src/db/migrations';
import { RedisService } from '../../src/db/redis.service';
import { MenusService } from '../../src/menus/menus.service';
import {
  PaymentProvider,
  PaymentRefusedError,
  PaymentRequest,
  ProviderState,
} from '../../src/payments/providers/payment-provider';
import { WalletService } from '../../src/payments/wallet.service';
import { UsersService } from '../../src/users/users.service';

export const PASSWORD = 'correct horse battery';
export type StaffRole = 'Admin' | 'Cashier' | 'ServingStaff' | 'KitchenStaff';

export interface Account {
  id: string;
  token: string;
  email: string;
  studentNumber?: string;
}

/** Leaves payments pending until a test decides what became of them. */
export class FakeProvider extends PaymentProvider {
  private readonly states = new Map<string, ProviderState>();
  private failNext = false;
  private loseNext = false;
  /** The secret part of the callback address of the last payment. */
  callbackKey = '';

  set(checkoutRequestId: string, state: ProviderState): void {
    this.states.set(checkoutRequestId, state);
  }

  failNextInitiate(): void {
    this.failNext = true;
  }

  /** The prompt is sent, but we never hear its id. */
  loseNextReply(): void {
    this.loseNext = true;
  }

  initiate(request: PaymentRequest): Promise<{ checkoutRequestId: string }> {
    this.callbackKey = request.callbackKey;
    if (this.failNext) {
      this.failNext = false;
      return Promise.reject(new PaymentRefusedError('M-Pesa is down'));
    }
    if (this.loseNext) {
      this.loseNext = false;
      return Promise.reject(new Error('The operation timed out'));
    }
    return Promise.resolve({ checkoutRequestId: `ws_CO_${randomUUID()}` });
  }

  query(checkoutRequestId: string): Promise<ProviderState> {
    return Promise.resolve(
      this.states.get(checkoutRequestId) ?? { state: 'PENDING' },
    );
  }
}

export interface Harness {
  app: NestExpressApplication;
  db: DataSource;
  redis: Redis;
  provider: FakeProvider;
  /** Emails and simulated texts the app has sent. */
  outbox: SendMailOptions[];
  student(o?: { balance?: number; points?: number }): Promise<Account>;
  staff(role: StaffRole): Promise<Account>;
  /** Adds a dish to the active menu. */
  dish(o: { price: number; portions: number }): Promise<{ id: string }>;
  order(
    token: string,
    dishId: string,
    quantity?: number,
  ): Promise<{ id: string }>;
  get(path: string, token?: string): request.Test;
  post(path: string, body?: object, token?: string): request.Test;
  request(
    method: 'get' | 'post' | 'patch' | 'delete',
    path: string,
  ): request.Test;
  reset(): Promise<void>;
  stop(): Promise<void>;
}

/** Creates an empty database in the test container and returns its URL. */
export async function createDatabase(
  name = `test_${randomBytes(6).toString('hex')}`,
): Promise<string> {
  const admin = new DataSource({
    type: 'postgres',
    url: process.env.INT_POSTGRES_URL,
  });
  await admin.initialize();
  await admin.query(`CREATE DATABASE ${name}`);
  await admin.destroy();
  const url = new URL(process.env.INT_POSTGRES_URL!);
  url.pathname = `/${name}`;
  return url.toString();
}

export async function migrate(url: string): Promise<string[]> {
  const db = new DataSource({ type: 'postgres', url, migrations });
  await db.initialize();
  const applied = await db.runMigrations();
  await db.destroy();
  return applied.map((migration) => migration.name);
}

export async function startHarness(): Promise<Harness> {
  // The name was chosen in env.ts, before the app's configuration was read.
  const name = new URL(process.env.DATABASE_URL!).pathname.slice(1);
  await migrate(await createDatabase(name));

  const provider = new FakeProvider();
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(PaymentProvider)
    .useValue(provider)
    .setLogger(false as never)
    .compile();

  const app = moduleRef.createNestApplication<NestExpressApplication>();
  configureApp(app);
  await app.init();
  await app.listen(0, '127.0.0.1');

  // Tests run scheduled jobs themselves.
  const scheduler = app.get(SchedulerRegistry);
  scheduler.getCronJobs().forEach((job) => void job.stop());
  scheduler.getIntervals().forEach((name) => scheduler.deleteInterval(name));

  const outbox: SendMailOptions[] = [];
  app.get(EmailService, { strict: false }).deliver = (message) => {
    outbox.push(message);
    return Promise.resolve();
  };

  const db = app.get(DataSource);
  const users = app.get(UsersService);
  const menus = app.get(MenusService);
  const wallet = app.get(WalletService);
  const jwt = app.get(JwtService, { strict: false });
  const redis = app.get(RedisService).getClient();
  const passwordHash = await bcrypt.hash(PASSWORD, 4);
  let menuId: Promise<string> | undefined;

  const account = async (
    role: string,
    extra: { studentNumber?: string } = {},
  ): Promise<Account> => {
    const email = `${randomUUID()}@strathmore.edu`;
    const user = await users.createUser({
      email,
      passwordHash,
      role,
      fullName: `Test ${role}`,
      phoneNumber: '0712345678',
      ...extra,
    });
    const token = jwt.sign({ sub: user.id, email, role });
    return { id: user.id, token, email, ...extra };
  };

  const http = () => request(app.getHttpServer());
  // Windows refuses connections when a test opens hundreds at once.
  const agent = new Agent({ keepAlive: true, maxSockets: 100 });
  const withToken = (test: request.Test, token?: string) => {
    void test.agent(agent);
    return token ? test.set('Authorization', `Bearer ${token}`) : test;
  };

  const harness: Harness = {
    app,
    db,
    redis,
    provider,
    outbox,

    async student({ balance = 0, points = 0 } = {}) {
      const student = await account('Student', {
        studentNumber: randomBytes(5).toString('hex'),
      });
      if (balance) {
        await db.transaction((manager) =>
          wallet.credit(manager, student.id, balance, `test:${student.id}`),
        );
      }
      if (points) {
        await db.query(
          'INSERT INTO loyalty_accounts (student_id, points_balance) VALUES ($1, $2)',
          [student.id, points],
        );
      }
      return student;
    },

    staff: (role) => account(role),

    async dish({ price, portions }) {
      menuId ??= menus
        .createMenu({ publishDate: '2026-01-15' })
        .then((menu) => menus.publishMenu(menu.id))
        .then((menu) => menu.id);
      const dish = await menus.addDish(await menuId, {
        name: `Dish ${randomBytes(3).toString('hex')}`,
        price,
        preparedQuantity: portions,
      });
      return { id: dish.id };
    },

    async order(token, dishId, quantity = 1) {
      const res = await harness
        .post('/orders', { items: [{ dishId, quantity }] }, token)
        .expect(201);
      return { id: (res.body as { id: string }).id };
    },

    get: (path, token) => withToken(http().get(path), token),
    post: (path, body = {}, token) =>
      withToken(http().post(path).send(body), token),

    request: (method, path) => withToken(http()[method](path)),

    async reset() {
      const tables = await db.query<Array<{ name: string }>>(
        `SELECT tablename AS name FROM pg_tables
         WHERE schemaname = 'public' AND tablename <> 'migrations'`,
      );
      const truncate = `TRUNCATE ${tables.map((t) => `"${t.name}"`).join(', ')} CASCADE`;
      // The last test may still be reading for a live update, which can
      // deadlock with this.
      await db.query(truncate).catch(() => db.query(truncate));
      await redis.flushdb();
      outbox.length = 0;
      menuId = undefined;
    },

    async stop() {
      agent.destroy();
      await app.close();
    },
  };
  return harness;
}
