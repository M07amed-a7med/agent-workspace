import { defineConfig } from 'vitest/config';
import { TEST_DATABASE_URL } from './test/test-database.js';

// End-to-end tests: the whole API against a real Postgres database.
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    globalSetup: ['./test/global-setup.ts'],
    // Placeholder keys: e2e tests never call Anthropic or OpenSandbox (the
    // agent is faked).
    env: {
      DATABASE_URL: TEST_DATABASE_URL,
      ANTHROPIC_API_KEY: 'not-used',
      OPEN_SANDBOX_API_KEY: 'not-used',
    },
    // The test files share one database, so they run one after another.
    fileParallelism: false,
  },
});
