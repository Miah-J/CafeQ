import * as Sentry from '@sentry/node';
import type { ErrorEvent, NodeOptions } from '@sentry/node';
import { redactText } from './redact';
import { requestContext } from './request-context';

let isOn = false;

/** Turns error tracking on when there is a DSN, and leaves it off if not. */
export function startErrorTracking(options: {
  dsn?: string;
  environment: string;
  transport?: NodeOptions['transport'];
}): void {
  isOn = Boolean(options.dsn);
  if (!isOn) return;

  Sentry.init({
    ...options,
    // The integrations read requests, queries and console output.
    defaultIntegrations: false,
    enableRuntimeChannelInjection: false,
    sendClientReports: false,
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      databaseQueryData: false,
      stackFrameVariables: false,
      frameContextLines: 0,
    },
    beforeBreadcrumb: () => null,
    beforeSend: keepSafeFields,
  });
}

export const errorTrackingIsOn = (): boolean => isOn;

/** Reports an error with a few plain labels, such as the route or the job. */
export function captureError(
  error: unknown,
  tags: Record<string, string> = {},
): void {
  if (!isOn) return;
  const requestId = requestContext.getStore()?.requestId;
  Sentry.captureException(error, {
    tags: { ...tags, ...(requestId && { requestId }) },
  });
}

export async function flushErrors(): Promise<void> {
  if (isOn) await Sentry.flush(2000);
}

/** False for errors the client caused, such as a missing page or bad JSON. */
export function isServerFault(error: unknown): boolean {
  const { status, statusCode } = Object(error) as {
    status?: unknown;
    statusCode?: unknown;
  };
  const code = status ?? statusCode;
  return typeof code !== 'number' || code >= 500;
}

/** Builds a new event, so anything not listed here is never sent. */
function keepSafeFields(event: ErrorEvent): ErrorEvent {
  return {
    type: undefined,
    event_id: event.event_id,
    timestamp: event.timestamp,
    platform: event.platform,
    level: event.level,
    environment: event.environment,
    release: event.release,
    tags: event.tags,
    exception: {
      values: event.exception?.values?.map((error) => ({
        type: error.type,
        value: error.value && redactText(error.value),
        stacktrace: {
          frames: error.stacktrace?.frames?.map((frame) => ({
            filename: frame.filename,
            function: frame.function,
            module: frame.module,
            lineno: frame.lineno,
            colno: frame.colno,
            in_app: frame.in_app,
          })),
        },
      })),
    },
  };
}
