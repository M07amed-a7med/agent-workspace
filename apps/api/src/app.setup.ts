import type { INestApplication } from '@nestjs/common';

/** Settings shared by main.ts and the end-to-end tests. */
export function configureApp<T extends INestApplication>(app: T): T {
  // Every route lives under /api, so the web app only needs to proxy one prefix.
  app.setGlobalPrefix('api');
  return app;
}
