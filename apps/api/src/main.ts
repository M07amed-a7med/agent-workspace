import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';
import { getConfig } from './config.js';

async function bootstrap() {
  const app = configureApp(await NestFactory.create(AppModule));
  // Close the database pool cleanly when the process is asked to stop.
  app.enableShutdownHooks();
  await app.listen(getConfig().PORT);
}
await bootstrap();
