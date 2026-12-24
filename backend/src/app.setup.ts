import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpAdapterHost } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import * as fs from 'fs';
import helmet from 'helmet';
import { join } from 'path';
import { setUpApiDocs } from './docs/api-docs';
import { ErrorFilter } from './observability/error.filter';
import { REQUEST_ID_HEADER, requestLog } from './observability/request-log';
import { SocketAdapter } from './socket.adapter';

export const UPLOADS_DIR = join(__dirname, '..', 'uploads');

/** Shared by main.ts and the integration tests, so both run the same app. */
export function configureApp(app: NestExpressApplication): void {
  const config = app.get(ConfigService);
  // How many proxies add to X-Forwarded-For. With 0 the header is ignored, so
  // a visitor cannot get around the sign-in limit by inventing addresses.
  app.set('trust proxy', config.getOrThrow<number>('proxies.trusted'));
  app.use(requestLog);
  app.useGlobalFilters(new ErrorFilter(app.get(HttpAdapterHost).httpAdapter));
  // The web app shows dish images from this origin.
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  const origin = config.getOrThrow<string>('web.origin');
  app.enableCors({ origin, exposedHeaders: [REQUEST_ID_HEADER] });
  app.useWebSocketAdapter(new SocketAdapter(app, origin));

  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  app.useStaticAssets(UPLOADS_DIR, { prefix: '/uploads' });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );
  if (config.getOrThrow<boolean>('docs.enabled')) setUpApiDocs(app);
}
