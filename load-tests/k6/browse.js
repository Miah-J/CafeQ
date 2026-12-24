// Many people reading the live menu.
import { baseOptions, readMenu, settings } from './lib.js';

export { handleSummary, warmUp as setup } from './lib.js';

export const options = {
  ...baseOptions,
  scenarios: {
    browse: {
      // A fixed number of new readers a second, however slow the replies get.
      executor: 'constant-arrival-rate',
      rate: settings.rate,
      timeUnit: '1s',
      duration: `${settings.duration}s`,
      preAllocatedVUs: Math.min(settings.rate, 300),
      maxVUs: Math.min(settings.rate * 5, 1000),
    },
  },
};

export default function () {
  readMenu();
}
