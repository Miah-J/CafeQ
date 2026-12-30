import { createHash } from 'crypto';
import { readFileSync } from 'fs';
import { join } from 'path';

export interface SampleDish {
  name: string;
  description: string;
  price: number;
  dietaryTags: string[];
  preparedQuantity: number;
}

/** The same menu as seed-active-menu.js. */
export const SAMPLE_MENU = JSON.parse(
  readFileSync(join(__dirname, '../../sample-menu.json'), 'utf8'),
) as SampleDish[];

export interface PlannedOrder {
  id: string;
  /** Position in the list of sample students. Null for a walk-in. */
  student: number | null;
  method: 'MPESA' | 'WALLET' | 'CASH';
  status: 'COLLECTED' | 'REFUNDED' | 'FAILED' | 'EXPIRED';
  failureReason: string | null;
  points: number;
  total: number;
  items: Array<{ id: string; dish: string; quantity: number; price: number }>;
  createdAt: Date;
  paidAt: Date;
  closedAt: Date;
}

const FAILURES = ['Request cancelled by user', 'The request timed out'];
/** How often each dish is chosen, in the order of the menu. */
const POPULARITY = [0.3, 0.27, 0.2, 0.12, 0.11];

/** The same text always gives the same id, so nothing is added twice. */
function idOf(text: string): string {
  const hex = createHash('sha256').update(text).digest('hex');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `4${hex.slice(13, 16)}`,
    `a${hex.slice(17, 20)}`,
    hex.slice(20, 32),
  ].join('-');
}

/** Random numbers that are the same for the same text (mulberry32). */
function randomFrom(text: string): () => number {
  let state = createHash('sha256').update(text).digest().readUInt32LE();
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

/**
 * The orders of one invented day, by the cafeteria's clock. A date always
 * gives the same orders.
 */
export function planDay(date: string, students: number): PlannedOrder[] {
  const random = randomFrom(date);
  const midnight = new Date(`${date}T00:00:00+03:00`).getTime();
  const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
  const weekend = weekday === 0 || weekday === 6;
  const count = Math.round((weekend ? 10 : 48) + random() * (weekend ? 6 : 22));

  return Array.from({ length: count }, (_, index) => {
    const id = idOf(`${date}/${index}`);
    // Most come for lunch, and the rest at any time from 8 to 17.
    const bell = (random() + random() + random()) / 3;
    const minute =
      random() < 0.75 ? 11 * 60 + bell * 210 : 8 * 60 + random() * 540;
    const createdAt = midnight + minute * 60_000;

    const student =
      random() < 0.78 ? Math.floor(random() ** 1.4 * students) : null;
    const luck = random();
    const status =
      student === null || luck < 0.9
        ? 'COLLECTED'
        : luck < 0.94
          ? 'REFUNDED'
          : luck < 0.98
            ? 'FAILED'
            : 'EXPIRED';
    const method =
      student === null
        ? 'CASH'
        : status === 'FAILED' || random() < 0.65
          ? 'MPESA'
          : 'WALLET';

    const chosen = new Set([pickDish(random())]);
    if (random() < 0.3) chosen.add(pickDish(random()));
    const items = [...chosen].map((dish) => ({
      id: idOf(`${date}/${index}/${dish}`),
      dish: SAMPLE_MENU[dish].name,
      quantity: random() < 0.88 ? 1 : 2,
      price: SAMPLE_MENU[dish].price,
    }));
    const value = items.reduce((sum, i) => sum + i.price * i.quantity, 0);
    const points =
      student !== null && status === 'COLLECTED' && random() < 0.07 ? 50 : 0;

    const paidAt =
      createdAt + (method === 'CASH' ? 0 : 5 + random() * 30) * 1e3;
    const collectedAt = createdAt + (7 + random() * 24) * 60_000;
    return {
      id,
      student,
      method,
      status,
      failureReason:
        status === 'FAILED' ? FAILURES[random() < 0.7 ? 0 : 1] : null,
      points,
      total: value - points,
      items,
      createdAt: new Date(createdAt),
      paidAt: new Date(paidAt),
      closedAt: new Date(
        status === 'COLLECTED'
          ? collectedAt
          : status === 'REFUNDED'
            ? midnight + (24 * 60 - 1) * 60_000
            : paidAt,
      ),
    };
  });
}

function pickDish(chance: number): number {
  let sum = 0;
  const index = POPULARITY.findIndex((share) => (sum += share) > chance);
  return index === -1 ? 0 : index;
}
