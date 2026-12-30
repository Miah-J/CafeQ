// Turns k6's numbers and the samples into a short report.

const ms = (value) => (value === undefined ? '-' : `${Math.round(value)} ms`);
const highest = (list, key) => Math.max(0, ...list.map((item) => item[key]));
const average = (list, key) =>
  list.length
    ? list.reduce((sum, item) => sum + item[key], 0) / list.length
    : 0;

function table(head, body) {
  const line = (cells) => `| ${cells.join(' | ')} |`;
  return [line(head), line(head.map(() => '---')), ...body.map(line)].join(
    '\n',
  );
}

const values = (metrics, name) => metrics[name]?.values ?? { count: 0 };
const spanSeconds = ({ count, min, max }) =>
  count > 1 ? Math.max(1, (max - min) / 1000) : 1;

/** Counts equal errors together. */
function groupErrors(errors) {
  const groups = new Map();
  for (const { step, status, message } of errors) {
    const key = `${step}: ${status || 'no reply'}, ${message}`;
    groups.set(key, (groups.get(key) ?? 0) + 1);
  }
  return [...groups].sort((a, b) => b[1] - a[1]);
}

/** One line for each second, place and reason. */
function groupLost(lost) {
  const groups = new Map();
  for (const { at, where, reason } of lost) {
    const key = `${at.slice(0, 19)}Z ${where}: ${reason}`;
    groups.set(key, (groups.get(key) ?? 0) + 1);
  }
  return [...groups].sort().map(([text, count]) => `${text} (${count} x)`);
}

export function summarise(metrics, errors, dishes) {
  const steps = Object.keys(metrics).flatMap((name) => {
    const [, step] = /^reply_time\{step:(.+)\}$/.exec(name) ?? [];
    const {
      count,
      med,
      'p(95)': p95,
      'p(99)': p99,
      max,
    } = metrics[name].values;
    return step && count ? [{ step, count, p50: med, p95, p99, max }] : [];
  });
  const countOf = (step) => steps.find((s) => s.step === step)?.count ?? 0;
  const clock = values(metrics, 'reply_clock');
  const orders = values(metrics, 'order_clock');
  const all = values(metrics, 'reply_time');
  return {
    steps,
    all: { p50: all.med, p95: all['p(95)'], p99: all['p(99)'] },
    checkout: ['wallet', 'M-Pesa'].map((method) => {
      const time = values(metrics, `checkout_time{method:${method}}`);
      return { method, count: time.count, p50: time.med, p95: time['p(95)'] };
    }),
    requests: clock.count,
    requestsPerSecond: clock.count / spanSeconds(clock),
    orders: orders.count,
    ordersPerSecond: orders.count / spanSeconds(orders),
    soldOut: countOf('sold out'),
    errors: errors.length,
    errorRate: clock.count ? errors.length / clock.count : 0,
    // Iterations k6 could not start in time, so the load was lower than asked.
    notStarted: metrics.dropped_iterations?.values.count ?? 0,
    replies: {
      dishes,
      confirmed: countOf('order placed') + countOf('counter order'),
      soldOut: countOf('sold out'),
      unanswered: errors.filter(({ step }) =>
        ['order placed', 'counter order'].includes(step),
      ).length,
    },
  };
}

export function writeReport(run) {
  const { summary, monitor, checks, errors } = run;
  const use = Object.entries(monitor.containers).map(([name, list]) => [
    name.replace('cafeq-load-', ''),
    `${Math.round(average(list, 'cpu'))}%`,
    `${Math.round(highest(list, 'cpu'))}%`,
    `${Math.round(highest(list, 'memory'))} MB`,
  ]);
  const { connections } = monitor;

  return [
    `# ${run.scenario}, ${run.startedAt}`,
    run.measured
      ? ''
      : '**Trial run. It shows that the test works; do not quote its numbers.**\n',
    `Code: ${run.commit}. Settings: ${JSON.stringify(run.settings)}.`,
    `Computer: ${run.computer}. It was ${run.loadBefore}% busy before the run.`,
    '',
    '## Data checks',
    '',
    ...checks.map(({ name, broken }) =>
      broken.length
        ? `- FAIL: ${name}: ${broken.length}, for example ${JSON.stringify(broken[0])}`
        : `- ok: ${name}`,
    ),
    '',
    `Unpaid orders waiting to expire: ${run.unpaid}.`,
    '',
    '## Speed',
    '',
    `${summary.requests} requests, ${summary.requestsPerSecond.toFixed(1)} a second. ` +
      `${summary.orders} orders, ${summary.ordersPerSecond.toFixed(1)} a second. ` +
      `${summary.soldOut} buyers were told "sold out". ` +
      `Errors: ${summary.errors} (${(summary.errorRate * 100).toFixed(2)}%).`,
    summary.notStarted
      ? `\n${summary.notStarted} iterations could not start in time, so the load was lower than asked for.`
      : '',
    '',
    table(
      ['Reply', 'Count', 'p50', 'p95', 'p99', 'Slowest'],
      [
        ...summary.steps.map((s) => [
          s.step,
          s.count,
          ...[s.p50, s.p95, s.p99, s.max].map(ms),
        ]),
        [
          'all',
          summary.steps.reduce((sum, { count }) => sum + count, 0),
          ...[summary.all.p50, summary.all.p95, summary.all.p99].map(ms),
          '',
        ],
      ],
    ),
    '',
    ...summary.checkout
      .filter(({ count }) => count)
      .map(
        ({ method, count, p50, p95 }) =>
          `From paying to a collection code with ${method}: p50 ${ms(p50)}, p95 ${ms(p95)} (${count}).`,
      ),
    '',
    '## Use of the computer',
    '',
    'CPU is in percent of one core.',
    '',
    table(['Container', 'Average CPU', 'Highest CPU', 'Highest memory'], use),
    '',
    `Database connections: at most ${highest(connections, 'open')} open, ` +
      `${highest(connections, 'active')} active, ` +
      `${highest(connections, 'waiting')} waiting for a lock ` +
      `(average ${average(connections, 'active').toFixed(1)} active, ` +
      `${average(connections, 'waiting').toFixed(1)} waiting).`,
    '',
    'Queries that took the most time in PostgreSQL:',
    '',
    table(
      ['Share', 'Calls', 'Average', 'Query'],
      run.queries.map((q) => [
        `${q.share}%`,
        q.calls,
        `${q.average} ms`,
        `\`${q.query.replace(/\s+/g, ' ').replaceAll('|', '\\|').slice(0, 110)}\``,
      ]),
    ),
    '',
    '## Errors and lost connections',
    '',
    ...(errors.length
      ? groupErrors(errors).map(([text, count]) => `- ${count} x ${text}`)
      : ['No errors.']),
    ...(run.lost.length
      ? groupLost(run.lost).map((text) => `- ${text}`)
      : ['No connection was lost.']),
    run.recovered
      ? 'The API was ready to serve after the run, without a restart.'
      : 'FAIL: the API was not ready to serve after the run.',
    '',
  ].join('\n');
}
