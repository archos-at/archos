import { createRequire } from "node:module";

type TrackPromise = (promise: Promise<unknown>, context: unknown) => Promise<unknown>;

const debuggable = createRequire(__filename)("@pulumi/pulumi/runtime/debuggable") as { debuggablePromise: TrackPromise };
const track = debuggable.debuggablePromise;

// 2026-12-28: source-mapping the stack Pulumi keeps per promise, for PULUMI_DEBUG_PROMISE_LEAKS alone, took a fifth of the suite's CPU time.
debuggable.debuggablePromise = (promise, context) => {
  const limit = Error.stackTraceLimit;
  Error.stackTraceLimit = 0;
  try {
    return track(promise, context);
  } finally {
    Error.stackTraceLimit = limit;
  }
};
