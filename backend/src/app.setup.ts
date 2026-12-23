import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';
import * as fs from 'fs';
import helmet from 'helmet';
import { join } from 'path';
import { REQUEST_ID_HEADER, requestLog } from './observability/request-log';
import { SocketAdapter } from './socket.adapter';

export const UPLOADS_DIR = join(__dirname, '..', 'uploads');

/** Shared by main.ts and the integration tests, so both run the same app. */
export function configureApp(app: NestExpressApplication): void {
  app.use(requestLog);
  // The web app shows dish images from this origin.
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  const origin = app.get(ConfigService).getOrThrow<string>('web.origin');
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
}
