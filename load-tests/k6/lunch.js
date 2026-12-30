// An ordinary lunch: browsing, ordering, the kitchen screen and the counter.
import { sleep } from 'k6';
import { scenario } from 'k6/execution';
import {
  baseOptions,
  collect,
  dishes,
  pay,
  placeOrder,
  readKitchen,
  readMenu,
  sellAtCounter,
  settings,
  students,
} from './lib.js';

export { handleSummary, warmUp as setup } from './lib.js';

const steady = (exec, perMinute, secondsEach) => ({
  executor: 'constant-arrival-rate',
  exec,
  rate: perMinute,
  timeUnit: '1m',
  duration: `${settings.duration}s`,
  preAllocatedVUs: Math.ceil((perMinute / 60) * secondsEach) + 5,
  maxVUs: 1000,
  gracefulStop: '60s',
});

export const options = {
  ...baseOptions,
  scenarios: {
    browsing: steady('browse', settings.rate * 60, 1),
    ordering: steady('order', settings.orders * 60, 15),
    counter: steady('counter', Math.ceil(settings.orders * 15), 5),
    kitchen: {
      executor: 'constant-vus',
      exec: 'kitchen',
      vus: 2,
      duration: `${settings.duration}s`,
    },
  },
};

const between = (low, high) => low + Math.random() * (high - low);

/** One or two different dishes, one or two portions of each. */
function tray() {
  const first = Math.floor(Math.random() * dishes.length);
  const items = [
    { dishId: dishes[first].id, quantity: Math.random() < 0.2 ? 2 : 1 },
  ];
  if (Math.random() < 0.4) {
    items.push({ dishId: dishes[(first + 1) % dishes.length].id, quantity: 1 });
  }
  return items;
}

export function browse() {
  readMenu();
}

export function order() {
  const number = scenario.iterationInTest;
  const student = students[number % students.length];
  readMenu();
  sleep(between(1, 3));
  const placed = placeOrder(student, tray());
  if (!placed) return;
  sleep(between(0.5, 2));
  const code = pay(student, placed, {
    wallet: number % 2 === 0,
    twoTabs: number % 10 < 2,
  });
  if (!code) return;
  sleep(between(2, 6));
  collect(code);
}

export function counter() {
  const sale = sellAtCounter(tray());
  if (!sale) return;
  sleep(between(1, 3));
  collect(sale.referenceCode);
}

export function kitchen() {
  readKitchen();
  sleep(5);
}
