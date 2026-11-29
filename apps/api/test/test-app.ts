import type { INestApplication } from '@nestjs/common';
import { getDrizzleToken } from '@nestjs/drizzle';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test, type TestingModuleBuilder } from '@nestjs/testing';
import { sql } from 'drizzle-orm';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import type { Database } from '../src/database/database.js';

/**
 * Starts the whole API in memory, configured the same way as main.ts.
 * `override` can swap providers, e.g. replace the real agent with a fake.
 */
export async function createTestApp(
  override: (builder: TestingModuleBuilder) => TestingModuleBuilder = (b) => b,
): Promise<INestApplication<App>> {
  const moduleRef = await override(
    Test.createTestingModule({ imports: [AppModule] }),
  ).compile();
  const app = configureApp(
    moduleRef.createNestApplication<NestExpressApplication>(),
  );
  await app.init();
  return app as INestApplication<App>;
}

export function getDatabase(app: INestApplication): Database {
  return app.get<Database>(getDrizzleToken());
}

/** Empties every table, so each test starts from a clean database. */
export async function resetDatabase(app: INestApplication) {
  await getDatabase(app).execute(sql`TRUNCATE chats, messages`);
}
