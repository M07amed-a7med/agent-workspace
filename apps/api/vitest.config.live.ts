import { defineConfig } from 'vitest/config';

// Tests that talk to the real local infrastructure (pnpm infra:up).
// Not part of `pnpm test` or CI.
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.live-spec.ts'],
    // The first sandbox may pull images; later ones start in seconds.
    hookTimeout: 180_000,
    testTimeout: 60_000,
  },
});
