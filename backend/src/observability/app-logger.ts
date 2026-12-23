import { ConsoleLogger, LogLevel } from '@nestjs/common';
import { redact, redactText } from './redact';
import { requestContext } from './request-context';

type Fields = Record<string, unknown>;

const hasMessage = (value: unknown): value is Fields & { message: string } =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as Fields).message === 'string';

/**
 * Nest's logger with JSON lines in production and plain text elsewhere. Every
 * line passes through the redaction, whoever wrote it.
 */
export class AppLogger extends ConsoleLogger {
  private readonly asJson: boolean;

  constructor(environment = process.env.NODE_ENV) {
    const json = environment === 'production';
    super({ json, colors: !json && Boolean(process.stdout.isTTY) });
    this.asJson = json;
  }

  protected printMessages(
    messages: unknown[],
    context?: string,
    logLevel?: LogLevel,
    writeStreamType?: 'stdout' | 'stderr',
    errorStack?: unknown,
  ): void {
    for (const message of messages) {
      const stack = message instanceof Error ? message.stack : errorStack;
      super.printMessages(
        [this.asJson ? redact(message) : this.toLine(message)],
        context,
        logLevel,
        writeStreamType,
        typeof stack === 'string' ? redactText(stack) : undefined,
      );
      // The base class prints stacks that were passed as text.
      if (message instanceof Error) this.printStackTrace(message.stack ?? '');
    }
  }

  protected getJsonLogObject(
    message: unknown,
    options: Parameters<ConsoleLogger['getJsonLogObject']>[1],
  ) {
    const requestId = requestContext.getStore()?.requestId;
    return {
      ...super.getJsonLogObject(message, options),
      ...(hasMessage(message) && message),
      ...(requestId && { requestId }),
    };
  }

  protected printStackTrace(stack: string): void {
    super.printStackTrace(stack && redactText(stack));
  }

  private toLine(message: unknown): unknown {
    const text = hasMessage(message)
      ? redact(message.message)
      : redact(message);
    const requestId = requestContext.getStore()?.requestId;
    if (!requestId || typeof text !== 'string') return text;
    return `${text} (${requestId.slice(0, 8)})`;
  }
}
