import { vi } from 'vitest'

const DAY_MS = 86_400_000
const INTEGRATION = /\.integration\.spec\./

/** Moves an unpinned clock `days` ahead, so an expected value that holds only on the day it was written fails before it merges. */
export function runClockAhead(days: number, spec = ''): void {
  if (!days || INTEGRATION.test(spec)) return
  const RealDate = globalThis.Date
  const realNow = RealDate.now
  const now = () => realNow() + (vi.getMockedSystemTime() === null ? days * DAY_MS : 0)
  RealDate.now = now
  globalThis.Date = new Proxy(RealDate, {
    construct: (target, args, newTarget) => Reflect.construct(target, args.length ? args : [now()], newTarget) as object,
  })
}
