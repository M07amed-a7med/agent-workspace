/**
 * End-to-end tests use their own database on the same Postgres server, so
 * they never touch development data. CI provides it as a service container.
 */
export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  'postgres://agent:agent@localhost:5432/agent_workspace_test';
