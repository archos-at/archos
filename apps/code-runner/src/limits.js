const MiB = 1024 * 1024;

export const LIMITS = Object.freeze({
  maxSourceBytes: 1 * MiB,
  maxInputBytes: 50 * MiB,
  maxOutputBytes: 50 * MiB,
  maxValueBytes: 8 * MiB,
  maxStdioBytes: 64 * 1024,
  defaultTimeoutMs: 60_000,
  maxTimeoutMs: 180_000,
  maxEntries: 10_000,
  maxToolNames: 32,
  maxToolCalls: 50,
  maxToolArgsBytes: 1 * MiB,
  maxToolResultBytes: 16 * MiB,
  maxToolFileBytes: 50 * MiB,
  maxToolOneFileBytes: 30 * MiB,
});

export const WORKSPACE_ROOT = "/workspace";
