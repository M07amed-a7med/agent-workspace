import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';
import { getConfig } from './config.js';

async function bootstrap() {
  const app = configureApp(
    await NestFactory.create<NestExpressApplication>(AppModule),
  );
  // Close the database pool cleanly when the process is asked to stop.
  app.enableShutdownHooks();
  const { PORT, HOST } = getConfig();
  await app.listen(PORT, HOST);
}
await bootstrap();
