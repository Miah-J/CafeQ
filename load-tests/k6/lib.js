import http from 'k6/http';
import { sleep } from 'k6';
import { SharedArray } from 'k6/data';
import { Counter, Trend } from 'k6/metrics';

// The run makes orders and payments, so it must never reach a real copy.
const LOCAL_HOSTS = ['cafeq-load-api', 'localhost', '127.0.0.1'];
const API = __ENV.API_URL || 'http://cafeq-load-api:3001';
const [, host] = /^http:\/\/([^/:@?#]+)(:\d+)?$/.exec(API) || [];
if (!LOCAL_HOSTS.includes(host)) {
  throw new Error(`Refused: ${API} is not a local address`);
}

const FILE = '/run-data/data.json';
const load = (name, pick) =>
  new SharedArray(name, () => pick(JSON.parse(open(FILE))));

export const students = load('students', (data) => data.students);
export const dishes = load('dishes', (data) => data.dishes);
const single = load('single', (data) => [
  { settings: data.settings, staff: data.staff },
]);
export const settings = single[0].settings;
export const staff = single[0].staff;

/** Every kind of reply. Each gets its own times in the report. */
const STEPS = [
  'menu',
  'order placed',
  'sold out',
  'wallet payment',
  'M-Pesa payment',
  'second tap refused',
  'payment status',
  'kitchen dishes',
  'kitchen tickets',
  'counter order',
  'code lookup',
  'item collected',
];
const WAITS = ['wallet', 'M-Pesa'];

const replyTime = new Trend('reply_time', true);
const checkoutTime = new Trend('checkout_time', true);
/** Clock times, whose lowest and highest give the length of the busy part. */
const replyClock = new Trend('reply_clock');
const orderClock = new Trend('order_clock');
const errors = new Counter('errors');

// k6 reports the times of a tag only when a threshold names it.
const everyTag = {};
for (const step of STEPS) {
  everyTag[`reply_time{step:${step}}`] = ['max>=0'];
}
for (const method of WAITS) {
  everyTag[`checkout_time{method:${method}}`] = ['max>=0'];
}

export const baseOptions = {
  thresholds: everyTag,
  summaryTrendStats: ['count', 'min', 'med', 'p(95)', 'p(99)', 'max'],
  setupTimeout: '60s',
};

const params = (token) => ({
  headers: {
    'Content-Type': 'application/json',
    ...(token && { Authorization: `Bearer ${token}` }),
  },
  timeout: '30s',
  // Replies are judged here, because a sold-out reply is a correct one.
  responseCallback: null,
});

const messageOf = (res) => {
  try {
    return String(res.json('message'));
  } catch {
    return res.error || 'no message';
  }
};

/** Files a reply under its step, or under errors when the step is null. */
function file(step, wanted, res) {
  replyClock.add(Date.now());
  if (step) {
    replyTime.add(res.timings.duration, { step });
    return true;
  }
  errors.add(1);
  console.error(
    JSON.stringify({
      at: new Date().toISOString(),
      step: wanted,
      status: res.status,
      message: messageOf(res),
    }),
  );
  return false;
}

const good = (res) => res.status === 200 || res.status === 201;

function get(step, path, token) {
  const res = http.get(`${API}${path}`, params(token));
  return file(good(res) ? step : null, step, res) ? res.json() : null;
}

function post(step, path, body, token) {
  const res = http.post(`${API}${path}`, JSON.stringify(body), params(token));
  return file(good(res) ? step : null, step, res) ? res.json() : null;
}

export const readMenu = () => get('menu', '/menus/active');
export const readKitchen = () => {
  get('kitchen dishes', '/kitchen/dishes', staff.kitchen);
  get('kitchen tickets', '/kitchen/tickets', staff.kitchen);
};

/** Lets Node.js and PostgreSQL get past their slow first requests. */
export function warmUp() {
  for (let i = 0; i < 20; i++) {
    http.batch(
      Array.from({ length: 10 }, (_, n) => [
        'GET',
        n % 2 ? `${API}/menus/active` : `${API}/payments/wallet/balance`,
        null,
        params(students[(i * 10 + n) % students.length].token),
      ]),
    );
  }
}

/** Returns the order, or null when there is none. */
export function placeOrder(student, items) {
  const res = http.post(
    `${API}/orders`,
    JSON.stringify({ items }),
    params(student.token),
  );
  const soldOut =
    res.status === 400 &&
    messageOf(res).startsWith('Insufficient portions left');
  const step = good(res) ? 'order placed' : soldOut ? 'sold out' : null;
  file(step, 'order placed', res);
  if (step !== 'order placed') return null;
  orderClock.add(Date.now());
  return res.json();
}

/**
 * Pays, sometimes twice at once from two tabs, and waits until the order is
 * confirmed. Returns the collection code.
 */
export function pay(student, order, { wallet, twoTabs }) {
  const started = Date.now();
  const step = wallet ? 'wallet payment' : 'M-Pesa payment';
  const request = [
    'POST',
    `${API}/payments/pay`,
    JSON.stringify({
      orderId: order.id,
      method: wallet ? 'WALLET' : 'MPESA',
      useWallet: wallet,
    }),
    params(student.token),
  ];
  const replies = http.batch(twoTabs ? [request, request] : [request]);
  // The first good reply counts. A second good one is an error.
  let accepted = null;
  for (const res of replies) {
    if (good(res) && !accepted) {
      accepted = res;
      file(step, step, res);
    } else {
      const refused = twoTabs && [400, 409].includes(res.status);
      file(refused ? 'second tap refused' : null, step, res);
    }
  }
  if (!accepted) return null;

  let { referenceCode } = accepted.json();
  // An impatient student has two tabs open, and both ask at the same moment.
  const question = [
    'GET',
    `${API}/payments/status/${order.id}`,
    null,
    params(student.token),
  ];
  while (!referenceCode && Date.now() - started < 60_000) {
    sleep(2);
    for (const res of http.batch(twoTabs ? [question, question] : [question])) {
      if (file(good(res) ? 'payment status' : null, 'payment status', res)) {
        referenceCode = res.json('referenceCode') || referenceCode;
      }
    }
  }
  if (referenceCode) {
    checkoutTime.add(Date.now() - started, {
      method: wallet ? 'wallet' : 'M-Pesa',
    });
  }
  return referenceCode;
}

export const sellAtCounter = (items) => {
  const sale = post(
    'counter order',
    '/orders/cashier',
    { items, paymentMethod: 'CASH' },
    staff.cashier,
  );
  if (sale) orderClock.add(Date.now());
  return sale;
};

export function collect(referenceCode) {
  const order = get(
    'code lookup',
    `/collection/lookup/${referenceCode}`,
    staff.serving,
  );
  for (const item of order ? order.items : []) {
    post(
      'item collected',
      `/collection/collect/${item.orderItemId}`,
      {},
      staff.serving,
    );
  }
}

export const handleSummary = (data) => ({
  '/run-data/k6.json': JSON.stringify(data.metrics),
});
