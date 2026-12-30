// Every student orders the same limited dish at the same moment, then pays.
import { sleep } from 'k6';
import { vu } from 'k6/execution';
import {
  baseOptions,
  dishes,
  pay,
  placeOrder,
  readMenu,
  settings,
  students,
  warmUp,
} from './lib.js';

export { handleSummary } from './lib.js';

export const options = {
  ...baseOptions,
  scenarios: {
    rush: {
      executor: 'per-vu-iterations',
      vus: settings.students,
      iterations: 1,
      maxDuration: '3m',
    },
  },
};

export function setup() {
  warmUp();
  return { opensAt: Date.now() + 5000 };
}

export default function ({ opensAt }) {
  const number = vu.idInTest - 1;
  const student = students[number];
  sleep(Math.max(0, opensAt - Date.now()) / 1000);

  readMenu();
  const order = placeOrder(student, [{ dishId: dishes[0].id, quantity: 1 }]);
  if (!order) return;
  sleep(Math.random() * 2);
  pay(student, order, {
    wallet: number % 2 === 0,
    twoTabs: number % 5 < 2,
  });
}
