import { afterAll } from 'vitest'

type ClosablePage = { happyDOM?: { abort(): Promise<void> } }
type Handle = ReturnType<typeof globalThis.setTimeout>
type Schedule = (callback: (...args: unknown[]) => void, delay?: number, ...args: unknown[]) => Handle
type Cancel = (handle?: Handle) => void
export type PageClock = { setTimeout: Schedule; clearTimeout: Cancel; setInterval: Schedule; clearInterval: Cancel }

function withSymbolsOf<T extends object>(original: object, wrapped: T): T {
  for (const key of Object.getOwnPropertySymbols(original)) {
    Object.defineProperty(wrapped, key, Object.getOwnPropertyDescriptor(original, key)!)
  }
  return wrapped
}

export function holdThePageTimers(clock: PageClock): { close(): number } {
  const pending = new Map<Handle, Cancel>()
  let closed = false
  const held = (schedule: Schedule, cancel: Cancel, once: boolean): Schedule =>
    withSymbolsOf(schedule, (callback, delay, ...args) => {
      const ran = (...given: unknown[]): void => {
        pending.delete(handle)
        callback(...given)
      }
      const handle: Handle = schedule(once ? ran : callback, delay, ...args)
      if (closed) cancel(handle)
      else pending.set(handle, cancel)
      return handle
    })
  const released = (cancel: Cancel): Cancel =>
    withSymbolsOf(cancel, (handle) => {
      if (handle !== undefined) pending.delete(handle)
      cancel(handle)
    })
  const { setTimeout, clearTimeout, setInterval, clearInterval } = clock
  Object.assign(clock, {
    setTimeout: held(setTimeout, clearTimeout, true),
    clearTimeout: released(clearTimeout),
    setInterval: held(setInterval, clearInterval, false),
    clearInterval: released(clearInterval),
  })
  return {
    close() {
      closed = true
      const left = pending.size
      for (const [handle, cancel] of pending) cancel(handle)
      pending.clear()
      return left
    },
  }
}

export function closeThePageWhileItsGlobalsStand(): void {
  if (typeof window === 'undefined') return
  const wait = globalThis.setTimeout
  const timers = holdThePageTimers(globalThis as unknown as PageClock)
  const frame = globalThis.requestAnimationFrame
  let closing = false
  const inertOnceClosing = (callback: FrameRequestCallback): number => (closing ? 0 : frame(callback))
  globalThis.requestAnimationFrame = inertOnceClosing
  window.requestAnimationFrame = inertOnceClosing
  afterAll(async () => {
    await new Promise((resolve) => wait(resolve, 1))
    closing = true
    timers.close()
    await (globalThis as ClosablePage).happyDOM?.abort()
  })
}
