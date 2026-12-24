import { createHmac, randomBytes } from "node:crypto";
import { Pool } from "pg";

const API_URL = "http://localhost:3501";

/** Never sent anywhere: these accounts exist only in the test database. */
export const PASSWORD = "a password for tests";

export type Role = "Student" | "Cashier" | "ServingStaff" | "KitchenStaff" | "Admin";

export interface Person {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  studentNumber: string | null;
  token: string;
}

export interface TestDish {
  id: string;
  name: string;
  price: number;
}

const unique = () => randomBytes(4).toString("hex");

/** Signed here because the API allows only 10 sign-ins a minute. */
function tokenFor(claims: { sub: string; email: string; role: Role }): string {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const body = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ ...claims, iat: now, exp: now + 3600 })}`;
  const signature = createHmac("sha256", process.env.JWT_SECRET!).update(body).digest("base64url");
  return `${body}.${signature}`;
}

/** Prepares people, dishes and orders, so each test starts from its own. */
export class Cafeteria {
  private readonly db = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
  private admin?: Promise<Person>;

  close = () => this.db.end();

  async call<T>(person: Person, path: string, method = "GET", body?: object): Promise<T> {
    const response = await fetch(API_URL + path, {
      method,
      headers: {
        Authorization: `Bearer ${person.token}`,
        ...(body && { "Content-Type": "application/json" }),
      },
      body: body && JSON.stringify(body),
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${text}`);
    return (text ? JSON.parse(text) : null) as T;
  }

  async person(role: Role): Promise<Person> {
    const id = unique();
    const email = `${role.toLowerCase()}-${id}@strathmore.edu`;
    const fullName = `Test ${role} ${id}`;
    const { rows } = await this.db.query<{ id: string }>(
      `INSERT INTO users (email, password_hash, role, full_name, phone_number)
       VALUES ($1, crypt($2, gen_salt('bf', 4)), $3,
               pgp_sym_encrypt($4, $6), pgp_sym_encrypt($5, $6))
       RETURNING id`,
      [email, PASSWORD, role, fullName, "0700000000", process.env.PGCRYPTO_KEY],
    );
    const studentNumber = role === "Student" ? `T-${id}` : null;
    if (studentNumber) {
      await this.db.query("INSERT INTO students (id, student_number) VALUES ($1, $2)", [
        rows[0].id,
        studentNumber,
      ]);
    }
    return {
      id: rows[0].id,
      email,
      fullName,
      role,
      studentNumber,
      token: tokenFor({ sub: rows[0].id, email, role }),
    };
  }

  async student({ wallet = 0 } = {}): Promise<Person> {
    const student = await this.person("Student");
    if (wallet > 0) {
      // A balance is always the sum of its entries.
      await this.db.query(
        `WITH entry AS (
           INSERT INTO wallet_entries (user_id, amount, idempotency_key)
           VALUES ($1::uuid, $2::numeric, 'e2e:' || $1)
         )
         INSERT INTO wallets (user_id, balance) VALUES ($1::uuid, $2::numeric)`,
        [student.id, wallet],
      );
    }
    return student;
  }

  async openMenu(): Promise<void> {
    const admin = await this.anAdmin();
    const { id } = await this.call<{ id: string }>(admin, "/menus", "POST", {
      publishDate: new Date().toISOString().slice(0, 10),
    });
    await this.call(admin, `/menus/${id}/publish`, "POST");
  }

  /** Puts a dish that no other test uses on the open menu. */
  async dish({ price, portions }: { price: number; portions: number }): Promise<TestDish> {
    const admin = await this.anAdmin();
    const menu = await this.call<{ id: string }>(admin, "/menus/active");
    const name = `Pilau ${unique()}`;
    const { id } = await this.call<{ id: string }>(admin, `/menus/${menu.id}/dishes`, "POST", {
      name,
      price,
      preparedQuantity: portions,
      dietaryTags: ["Halal"],
    });
    return { id, name, price };
  }

  /** An order of one portion of each dish, paid from the wallet. */
  async paidOrder(student: Person, ...dishes: TestDish[]): Promise<{ id: string; code: string }> {
    const { id } = await this.call<{ id: string }>(student, "/orders", "POST", {
      items: dishes.map((dish) => ({ dishId: dish.id, quantity: 1 })),
    });
    const { referenceCode } = await this.call<{ referenceCode: string }>(
      student,
      "/payments/pay",
      "POST",
      { orderId: id, method: "WALLET", useWallet: true },
    );
    return { id, code: referenceCode };
  }

  async walletOf(student: Person): Promise<number> {
    const { balance } = await this.call<{ balance: number }>(student, "/payments/wallet/balance");
    return Number(balance);
  }

  /**
   * Makes M-Pesa decline an open payment. The simulator approves every payment
   * it started, so this one gets an id that the simulator doesn't know. The API
   * then hears "failed" from it and settles that the way it always does.
   */
  async declinePayment(orderId: string): Promise<void> {
    const { rowCount } = await this.db.query(
      `UPDATE payments SET checkout_request_id = 'e2e-declined-' || id::text
       WHERE order_id = $1 AND method = 'MPESA' AND status = 'PENDING'`,
      [orderId],
    );
    if (rowCount !== 1) throw new Error(`Order ${orderId} has no open M-Pesa payment`);
  }

  private anAdmin(): Promise<Person> {
    return (this.admin ??= this.person("Admin"));
  }
}
