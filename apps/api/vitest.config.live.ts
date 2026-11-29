import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { defineConfig } from 'vitest/config';

/**
 * The OpenSandbox server's API key, which the SDK reads from the environment:
 * already set (as in CI), or else taken from the repo's .env.
 */
function openSandboxApiKey(): string {
  if (process.env.OPEN_SANDBOX_API_KEY) return process.env.OPEN_SANDBOX_API_KEY;
  try {
    const env = parseEnv(
      readFileSync(new URL('../../.env', import.meta.url), 'utf8'),
    );
    return env.OPEN_SANDBOX_API_KEY ?? '';
  } catch {
    return '';
  }
}

// Tests in real sandboxes: needs `pnpm infra:up` and `pnpm sandbox:image`.
// Not part of `pnpm test`; CI runs them on Linux (.github/workflows/ci.yml).
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.live-spec.ts'],
    env: { OPEN_SANDBOX_API_KEY: openSandboxApiKey() },
    // The first sandbox may pull images; later ones start in seconds.
    hookTimeout: 180_000,
    testTimeout: 60_000,
  },
});
