import { defineConfig } from 'vitest/config';

// The unit suite: pure rules, the import's conversion, the social hand-off, the
// choices. No database; `bun run test:db` runs tests/int.
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    environment: 'node',
    // A guard against a hang, never a speed limit.
    testTimeout: 120_000,
    hookTimeout: 120_000,
    include: ['tests/**/*.test.ts', 'scripts/**/*.test.mjs', 'social/**/*.test.mjs'],
    exclude: ['tests/int/**', 'node_modules/**'],
  },
});
