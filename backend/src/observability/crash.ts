import { Logger } from '@nestjs/common';
import { captureError, flushErrors } from './error-tracking';

/**
 * Node prints an uncaught error with all its fields, and those of a database
 * error include our keys. This logs it safely and stops the process as well.
 */
export async function crash(
  error: unknown,
  exit: (code: number) => void = (code) => process.exit(code),
): Promise<void> {
  new Logger('Crash').fatal(error);
  captureError(error, { source: 'crash' });
  await flushErrors();
  exit(1);
}
