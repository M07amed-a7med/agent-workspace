import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  // Every route lives under /api, so the web app only needs to proxy one prefix.
  app.setGlobalPrefix('api');
  // 4000 rather than 3000, which other local dev servers often occupy.
  await app.listen(process.env.PORT ?? 4000);
}
await bootstrap();
