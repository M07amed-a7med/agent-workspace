import type { INestApplication } from '@nestjs/common';
import { getDrizzleToken } from '@nestjs/drizzle';
import { Test } from '@nestjs/testing';
import { sql } from 'drizzle-orm';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import type { Database } from '../src/database/database.js';

/** Starts the whole API in memory, configured the same way as main.ts. */
export async function createTestApp(): Promise<INestApplication<App>> {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  const app = configureApp(
    moduleRef.createNestApplication<INestApplication<App>>(),
  );
  await app.init();
  return app;
}

export function getDatabase(app: INestApplication): Database {
  return app.get<Database>(getDrizzleToken());
}

/** Empties every table, so each test starts from a clean database. */
export async function resetDatabase(app: INestApplication) {
  await getDatabase(app).execute(sql`TRUNCATE chats, messages`);
}
