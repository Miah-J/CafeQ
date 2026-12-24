import { HttpException, NotFoundException } from '@nestjs/common';
import { createTransport, type ErrorEvent } from '@sentry/node';
import {
  captureError,
  errorTrackingIsOn,
  flushErrors,
  isServerFault,
  startErrorTracking,
} from './error-tracking';
import { requestContext } from './request-context';

const DSN = 'https://key@errors.cafeq.test/1';

describe('error tracking', () => {
  let sent: string[];
  const transport = (
    options: Parameters<typeof createTransport>[0],
  ): ReturnType<typeof createTransport> =>
    createTransport(options, ({ body }) => {
      sent.push(typeof body === 'string' ? body : Buffer.from(body).toString());
      return Promise.resolve({ statusCode: 200 });
    });
  const start = (dsn?: string) =>
    startErrorTracking({ dsn, environment: 'test', transport });
  /** Lines: envelope header, item header, event. */
  const events = () =>
    sent.map((envelope) => JSON.parse(envelope.split('\n')[2]) as ErrorEvent);

  beforeEach(() => {
    sent = [];
  });

  it('is off without a DSN', async () => {
    start(undefined);
    captureError(new Error('boom'));
    await flushErrors();
    expect(errorTrackingIsOn()).toBe(false);
    expect(sent).toEqual([]);
  });

  it('sends the error, where it happened and the request id', async () => {
    start(DSN);
    requestContext.run({ requestId: 'abc-123' }, () =>
      captureError(new TypeError('boom'), { route: '/orders/:id' }),
    );
    await flushErrors();
    const [event, ...rest] = events();
    expect(rest).toEqual([]);
    expect(event).toMatchObject({
      environment: 'test',
      tags: { requestId: 'abc-123', route: '/orders/:id' },
    });
    const error = event.exception?.values?.[0];
    expect(error).toMatchObject({ type: 'TypeError', value: 'boom' });
    expect(JSON.stringify(error?.stacktrace)).toContain('error-tracking.spec');
  });

  it('sends no personal data, keys or source code', async () => {
    start(DSN);
    const password = 'local-variable-value';
    const error = Object.assign(
      new Error(`No SMS to 0712345678 or jane@strathmore.edu`),
      { query: 'SELECT $1', parameters: ['Jane Doe', 'encryption-key'] },
    );
    expect(password).toBeTruthy();
    captureError(error);
    captureError({ fullName: 'Jane Doe', phoneNumber: '0712345678' });
    await flushErrors();
    expect(events()).toHaveLength(2);
    const text = sent.join('\n');
    expect(text).toContain('No SMS to [redacted]');
    expect(text).not.toMatch(
      /0712345678|jane@|Jane Doe|encryption-key|local-variable-value|SELECT/,
    );
    for (const event of events()) {
      for (const field of ['user', 'request', 'extra', 'breadcrumbs']) {
        expect(event).not.toHaveProperty(field);
      }
      expect(event).not.toHaveProperty('server_name');
    }
  });

  it.each([
    [new NotFoundException(), false],
    [Object.assign(new Error('Bad JSON'), { statusCode: 400 }), false],
    [new HttpException('Bad gateway', 502), true],
    [new Error('boom'), true],
    ['text', true],
  ])('knows whether %s is our fault', (error, expected) =>
    expect(isServerFault(error)).toBe(expected),
  );
});
