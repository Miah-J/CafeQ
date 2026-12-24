import { AppLogger } from './app-logger';
import { requestContext } from './request-context';

describe('AppLogger', () => {
  let output: string;

  beforeEach(() => {
    output = '';
    for (const stream of [process.stdout, process.stderr]) {
      jest.spyOn(stream, 'write').mockImplementation((text) => {
        output += String(text);
        return true;
      });
    }
  });
  afterEach(() => jest.restoreAllMocks());

  const entry = () => JSON.parse(output) as Record<string, unknown>;

  it('writes one JSON object per line in production', () => {
    new AppLogger('production').warn('Ignored a callback', 'Payments');
    expect(output.match(/\n/g)).toHaveLength(1);
    expect(entry()).toMatchObject({
      level: 'warn',
      context: 'Payments',
      message: 'Ignored a callback',
    });
  });

  it('adds the id of the current request', () => {
    requestContext.run({ requestId: 'abc-123' }, () =>
      new AppLogger('production').log('Hello', 'Test'),
    );
    expect(entry().requestId).toBe('abc-123');
  });

  it('puts structured fields next to the message', () => {
    new AppLogger('production').log({ message: 'Done', status: 200 }, 'Test');
    expect(entry()).toMatchObject({ message: 'Done', status: 200 });
  });

  it('writes plain text in development', () => {
    requestContext.run({ requestId: 'abcdef12-3456' }, () =>
      new AppLogger('development').log({ message: 'Done', status: 200 }, 'T'),
    );
    expect(output).toContain('Done');
    expect(output).toContain('abcdef12');
    expect(output).not.toContain('{');
    // Colour codes are for a terminal, not for a file.
    expect(output).not.toContain('\u001b');
  });

  it.each(['production', 'development'])(
    'hides personal data in messages and stacks in %s',
    (environment) => {
      const logger = new AppLogger(environment);
      const error = Object.assign(new Error('No SMS to 0712345678'), {
        parameters: ['Jane Doe'],
      });
      logger.log('Hello jane@strathmore.edu');
      logger.error(error);
      logger.error('Failed for 0712345678', error.stack, 'Sms');
      expect(output).toContain('No SMS to [redacted]');
      expect(output).toContain('app-logger.spec');
      expect(output).not.toMatch(/0712345678|jane@|Jane Doe/);
    },
  );
});
