import { defineConfig } from 'drizzle-kit';

// Used by `pnpm --filter api db:generate` to turn schema changes into SQL
// migrations in ./drizzle. Generating needs no database connection.
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/database/schema.ts',
  out: './drizzle',
});
