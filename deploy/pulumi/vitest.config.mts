import { availableParallelism } from "node:os";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    setupFiles: ["./src/test-support/pulumi-promise-stacks.ts"],
    pool: "threads",
    maxWorkers: Math.min(8, availableParallelism()),
    // A guard against a hang, never a speed limit: a runner under load takes many times a laptop's time.
    testTimeout: 120_000,
    hookTimeout: 120_000,
  },
});
