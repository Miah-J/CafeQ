import { randomUUID } from 'crypto';
import { Logger } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { redactText } from './redact';
import { requestContext } from './request-context';

export const REQUEST_ID_HEADER = 'X-Request-Id';

const UUID = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i;
const logger = new Logger('Request');

/**
 * The route with its ids filled in. Other parameters keep their names,
 * because they hold student numbers, collection codes and callback keys.
 */
export function pathOf(req: Request): string {
  const route = (req.route as { path?: unknown } | undefined)?.path;
  if (typeof route !== 'string') return redactText(req.path);
  return route.replace(/:(\w+)/g, (name, key: string) => {
    const value = req.params[key];
    return typeof value === 'string' && UUID.test(value) ? value : name;
  });
}

/** Gives every request an id and logs how it ended. */
export function requestLog(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const context = { requestId: randomUUID() };
  const startedAt = performance.now();
  res.setHeader(REQUEST_ID_HEADER, context.requestId);

  res.once('close', () =>
    requestContext.run(context, () => {
      const path = pathOf(req);
      const status = res.statusCode;
      // Probes come every few seconds and say nothing while all is well.
      if (path.startsWith('/health/') && status < 400) return;

      const durationMs = Math.round(performance.now() - startedAt);
      const aborted = !res.writableFinished;
      const entry = {
        message: `${req.method} ${path} ${aborted ? 'aborted' : status} ${durationMs}ms`,
        method: req.method,
        path,
        status,
        durationMs,
        ...(aborted && { aborted }),
      };
      if (status >= 500) logger.error(entry);
      else logger.log(entry);
    }),
  );
  requestContext.run(context, next);
}
