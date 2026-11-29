import type { NestExpressApplication } from '@nestjs/platform-express';

/** Settings shared by main.ts and the end-to-end tests. */
export function configureApp<T extends NestExpressApplication>(app: T): T {
  // Every route lives under /api, so the web app only needs to proxy one prefix.
  app.setGlobalPrefix('api');
  // A message can carry up to 5 attachments of 4 MB, sent as base64 text.
  app.useBodyParser('json', { limit: '30mb' });
  return app;
}
