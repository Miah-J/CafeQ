import { ArgumentsHost, Catch } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import type { Request } from 'express';
import { captureError, isServerFault } from './error-tracking';
import { pathOf } from './request-log';

/** Reports server errors, then lets Nest answer as it always does. */
@Catch()
export class ErrorFilter extends BaseExceptionFilter {
  catch(error: unknown, host: ArgumentsHost): void {
    if (isServerFault(error)) {
      const req = host.switchToHttp().getRequest<Request>();
      captureError(error, { method: req.method, route: pathOf(req) });
    }
    super.catch(error, host);
  }
}
