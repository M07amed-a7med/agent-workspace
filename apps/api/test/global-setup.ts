import pg from 'pg';
import { TEST_DATABASE_URL } from './test-database.js';

/**
 * Runs once before the end-to-end tests: creates the test database if it
 * doesn't exist yet. The app applies the migrations itself when it starts.
 */
export async function setup() {
  const url = new URL(TEST_DATABASE_URL);
  const name = decodeURIComponent(url.pathname.slice(1));
  url.pathname = '/postgres';

  const client = new pg.Client({ connectionString: url.toString() });
  await client.connect();
  try {
    const { rowCount } = await client.query(
      'SELECT 1 FROM pg_database WHERE datname = $1',
      [name],
    );
    if (!rowCount) {
      await client.query(`CREATE DATABASE ${client.escapeIdentifier(name)}`);
    }
  } finally {
    await client.end();
  }
}
