import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { validateEnv } from './config/env.validation';
import { AppLogger } from './observability/app-logger';
import { crash } from './observability/crash';
import { startErrorTracking } from './observability/error-tracking';

async function bootstrap() {
  const logger = new AppLogger();
  Logger.overrideLogger(logger);
  process.on('uncaughtException', (error) => void crash(error));
  const env = validateEnv(process.env);
  startErrorTracking({
    dsn: env.SENTRY_DSN,
    environment: env.NODE_ENV,
  });
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger,
  });
  configureApp(app);

  const port = process.env.PORT ?? 3001;
  await app.listen(port);
  new Logger('Startup').log(`The API is running on port ${port}`);
}
void bootstrap();
