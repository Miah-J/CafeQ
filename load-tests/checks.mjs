// What must be true of the data after any run. Each check selects the rows that
// break its rule. "damage" breaks the rule on purpose, to prove the check works.
import { redis, rows, sql } from './stack.mjs';

const PAID = `('CONFIRMED', 'PARTIALLY_COLLECTED', 'COLLECTED')`;
const HOLDS = `('PENDING', 'CONFIRMED', 'PARTIALLY_COLLECTED', 'COLLECTED',
                'PARTIALLY_REFUNDED')`;
const A_PAID_ORDER = `(SELECT id FROM orders WHERE status IN ${PAID}
                       ORDER BY id LIMIT 1)`;

const SOLD = `
  SELECT dish.id, dish.name, dish.prepared_quantity AS prepared,
         COALESCE(SUM(item.quantity) FILTER (
           WHERE item.status <> 'REFUNDED' AND o.status IN ${HOLDS}), 0)::int
           AS sold
  FROM dishes dish
  LEFT JOIN order_items item ON item.dish_id = dish.id
  LEFT JOIN orders o ON o.id = item.order_id
  GROUP BY dish.id`;

export const CHECKS = [
  {
    name: 'No dish is oversold',
    broken: `SELECT name, sold, prepared FROM (${SOLD}) d WHERE sold > prepared`,
    damage: `UPDATE order_items SET quantity = quantity + 100000
             WHERE order_id = ${A_PAID_ORDER}`,
  },
  {
    name: 'Every wallet balance equals its entries',
    broken: `
      SELECT user_id, balance, entries FROM wallets
      FULL JOIN (SELECT user_id, SUM(amount) AS entries
                 FROM wallet_entries GROUP BY user_id) e USING (user_id)
      WHERE COALESCE(balance, 0) <> COALESCE(entries, 0)`,
    damage: `UPDATE wallets SET balance = balance + 1
             WHERE id = (SELECT id FROM wallets LIMIT 1)`,
  },
  {
    name: 'Every paid order was paid exactly once',
    broken: `
      SELECT o.id AS order_id, o.total_amount AS price,
             COALESCE(SUM(CASE p.kind WHEN 'ORDER' THEN p.amount
                          ELSE -p.amount END), 0) AS paid
      FROM orders o
      LEFT JOIN payments p ON p.order_id = o.id AND p.status = 'COMPLETED'
      WHERE o.status IN ${PAID}
      GROUP BY o.id
      HAVING COALESCE(SUM(CASE p.kind WHEN 'ORDER' THEN p.amount
                          ELSE -p.amount END), 0) <> o.total_amount`,
    damage: `INSERT INTO payments (order_id, user_id, amount, method, status, kind)
             SELECT id, user_id, total_amount, 'MPESA', 'COMPLETED', 'ORDER'
             FROM orders WHERE id = ${A_PAID_ORDER}`,
  },
  {
    name: 'No paid order was also credited to the wallet',
    broken: `
      SELECT p.order_id, e.amount FROM wallet_entries e
      JOIN payments p ON e.idempotency_key IN ('late:' || p.id, 'topup:' || p.id)
      JOIN orders o ON o.id = p.order_id WHERE o.status IN ${PAID}`,
    damage: `INSERT INTO wallet_entries (user_id, amount, idempotency_key)
             SELECT user_id, amount, 'late:' || id FROM payments
             WHERE user_id IS NOT NULL AND status = 'COMPLETED' LIMIT 1`,
  },
  {
    name: 'Every wallet payment was taken from the wallet once',
    broken: `
      SELECT p.id AS payment_id, p.amount, e.amount AS entry FROM payments p
      LEFT JOIN wallet_entries e ON e.idempotency_key = 'payment:' || p.id
      WHERE p.method = 'WALLET' AND p.kind = 'ORDER' AND p.status = 'COMPLETED'
        AND e.amount IS DISTINCT FROM -p.amount`,
    damage: `DELETE FROM wallet_entries WHERE id = (
               SELECT id FROM wallet_entries
               WHERE idempotency_key LIKE 'payment:%' LIMIT 1)`,
  },
  {
    name: 'No payment is still waiting',
    broken: `SELECT id AS payment_id, order_id, created_at,
                    checkout_request_id IS NOT NULL AS started
             FROM payments WHERE status = 'PENDING'`,
    // When the answer of M-Pesa was lost, the API waits: money may have moved.
    unlessCut: ({ started }) => !started,
    damage: `UPDATE payments SET status = 'PENDING', checkout_request_id = 'x'
             WHERE order_id = ${A_PAID_ORDER}`,
  },
  {
    name: 'No paid order is left unconfirmed',
    broken: `
      SELECT o.id AS order_id, o.status FROM orders o
      WHERE o.status IN ('PENDING', 'FAILED', 'EXPIRED') AND EXISTS (
        SELECT 1 FROM payments p WHERE p.order_id = o.id
          AND p.kind = 'ORDER' AND p.status = 'COMPLETED'
          AND NOT EXISTS (SELECT 1 FROM wallet_entries e
                          WHERE e.idempotency_key = 'late:' || p.id))`,
    damage: `UPDATE orders SET status = 'PENDING' WHERE id = ${A_PAID_ORDER}`,
  },
  {
    name: 'Every paid order has a collection code',
    broken: `
      SELECT o.id AS order_id FROM orders o
      LEFT JOIN reference_numbers r ON r.order_id = o.id
      WHERE o.status IN ${PAID} AND r.id IS NULL`,
    damage: `DELETE FROM reference_numbers WHERE order_id = ${A_PAID_ORDER}`,
  },
  {
    name: 'Every order total matches its items',
    broken: `
      SELECT o.id AS order_id, o.total_amount AS total,
             SUM(i.quantity * i.unit_price) AS items
      FROM orders o LEFT JOIN order_items i ON i.order_id = o.id
      GROUP BY o.id
      HAVING o.total_amount + COALESCE(o.points_redeemed, 0)
             IS DISTINCT FROM SUM(i.quantity * i.unit_price)`,
    damage: `DELETE FROM order_items WHERE order_id = ${A_PAID_ORDER}`,
  },
  {
    name: 'Collected orders and items agree',
    broken: `
      SELECT o.id AS order_id, o.status FROM orders o
      JOIN order_items i ON i.order_id = o.id
      WHERE o.status IN ${PAID}
      GROUP BY o.id
      HAVING (o.status = 'COLLECTED') <> bool_and(i.status = 'COLLECTED')
          OR (o.status = 'CONFIRMED') <> bool_and(i.status = 'PENDING')`,
    damage: `UPDATE order_items SET status = CASE status
               WHEN 'PENDING' THEN 'COLLECTED' ELSE 'PENDING' END
             WHERE order_id = ${A_PAID_ORDER}`,
  },
  {
    name: 'Every points balance equals its history',
    broken: `
      SELECT a.student_id, a.points_balance,
             COALESCE(SUM(t.amount), 0) AS history
      FROM loyalty_accounts a
      LEFT JOIN loyalty_transactions t ON t.loyalty_account_id = a.id
      GROUP BY a.id HAVING a.points_balance <> COALESCE(SUM(t.amount), 0)`,
    damage: `INSERT INTO loyalty_accounts (student_id, points_balance)
             SELECT id, 5 FROM students LIMIT 1
             ON CONFLICT (student_id)
             DO UPDATE SET points_balance = loyalty_accounts.points_balance + 5`,
  },
];

const counterOf = (dishId) => redis('GET', `dish:availability:${dishId}`);

/**
 * Redis must agree with the orders, or portions are lost. After a cut it may
 * show too many, because a new count misses orders that are not saved yet.
 * PostgreSQL refuses the buyer who finds out, and the dish is counted again.
 */
function wrongCounters({ cut }) {
  return rows(SOLD)
    .map((dish) => ({
      name: dish.name,
      left: dish.prepared - dish.sold,
      counter: counterOf(dish.id),
    }))
    .filter(({ left, counter }) => {
      if (counter === '') return false;
      return cut ? Number(counter) < left : Number(counter) !== left;
    });
}

/** The API and the database must agree on how many orders there are. */
function countOrders(replies) {
  const [{ saved }] = rows('SELECT COUNT(*)::int AS saved FROM orders');
  const { confirmed, unanswered } = replies;
  // A request that got no answer may still have saved its order.
  const agree = saved >= confirmed && saved <= confirmed + unanswered;
  return agree ? [] : [{ saved, confirmed, unanswered }];
}

/** Buyers were turned away, so nothing may be left over. */
function unsoldPortions(replies) {
  if (!replies.soldOut) return [];
  // An order that failed held its portion while others were turned away.
  const left = rows(SOLD).filter(
    ({ sold, prepared }) => sold + replies.unanswered < prepared,
  );
  // With several dishes on sale we cannot tell which one was refused.
  return replies.dishes === 1 ? left : [];
}

/** Waits for the last M-Pesa payments, which take 3 seconds to approve. */
export async function waitUntilQuiet(seconds = 30) {
  const deadline = Date.now() + seconds * 1000;
  while (Date.now() < deadline) {
    if (sql(`SELECT COUNT(*) FROM payments WHERE status = 'PENDING'`) === '0') {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
}

export function runChecks(replies) {
  const results = CHECKS.map(({ name, broken, unlessCut }) => ({
    name,
    broken: rows(broken).filter((row) => !(replies.cut && unlessCut?.(row))),
  }));
  results.push(
    { name: 'Redis counts the same portions', broken: wrongCounters(replies) },
    { name: 'Every accepted order was saved', broken: countOrders(replies) },
    {
      name: 'Sold out only when nothing is left',
      broken: unsoldPortions(replies),
    },
  );
  return results;
}

/** Orders nobody paid for. They are allowed, and expire after 10 minutes. */
export const unpaidOrders = () =>
  Number(sql(`SELECT COUNT(*) FROM orders WHERE status = 'PENDING'`));

/** Damages the data once for each check, and undoes it after looking. */
export function proveChecks(replies) {
  const proven = CHECKS.map(({ name, broken, damage }) => {
    const count = (query) => `SELECT COUNT(*) FROM (${query}) r;`;
    const output = sql(
      `BEGIN; ${count(broken)} ${damage}; ${count(broken)} ROLLBACK;`,
    );
    const [before, after] = output.split('\n').map(Number);
    return { name, before, after };
  });

  const before = wrongCounters(replies).length;
  const [dish] = rows('SELECT id FROM dishes LIMIT 1');
  const counter = counterOf(dish.id);
  redis('SET', `dish:availability:${dish.id}`, '-1');
  proven.push({
    name: 'Redis counts the same portions',
    before,
    after: wrongCounters(replies).length,
  });
  if (counter === '') redis('DEL', `dish:availability:${dish.id}`);
  else redis('SET', `dish:availability:${dish.id}`, counter);

  proven.push({
    name: 'Every accepted order was saved',
    before: countOrders(replies).length,
    after: countOrders({ ...replies, confirmed: 1_000_000 }).length,
  });

  // Only a rush for one dish turns buyers away, so only there it can be proved.
  if (!replies.soldOut || replies.dishes !== 1) return proven;
  const undersold = unsoldPortions(replies).length;
  const extra = replies.unanswered + 1;
  sql(`UPDATE dishes SET prepared_quantity = prepared_quantity + ${extra}`);
  proven.push({
    name: 'Sold out only when nothing is left',
    before: undersold,
    after: unsoldPortions(replies).length,
  });
  sql(`UPDATE dishes SET prepared_quantity = prepared_quantity - ${extra}`);
  return proven;
}
