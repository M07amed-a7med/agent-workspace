import { defineConfig } from 'vitest/config';

// Tests in real sandboxes: needs `pnpm infra:up` and `pnpm sandbox:image`.
// Not part of `pnpm test`; CI runs them on Linux (.github/workflows/ci.yml).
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
