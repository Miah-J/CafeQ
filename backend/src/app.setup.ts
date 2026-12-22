import { ValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import * as fs from 'fs';
import { join } from 'path';

export const UPLOADS_DIR = join(__dirname, '..', 'uploads');

/** Shared by main.ts and the integration tests, so both run the same app. */
export function configureApp(app: NestExpressApplication): void {
  app.enableCors();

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
