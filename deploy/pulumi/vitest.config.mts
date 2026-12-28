import { availableParallelism } from "node:os";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    pool: "threads",
    maxWorkers: Math.min(8, availableParallelism()),
    // A guard against a hang, never a speed limit: a runner under load takes many times a laptop's time.
    testTimeout: 120_000,
    hookTimeout: 120_000,
  },
});
