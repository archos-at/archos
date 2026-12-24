import { afterAll } from 'vitest'

type ClosablePage = { happyDOM?: { abort(): Promise<void> } }

export function closeThePageWhileItsGlobalsStand(): void {
  if (typeof window === 'undefined') return
  const wait = globalThis.setTimeout
  const frame = globalThis.requestAnimationFrame
  let closing = false
  const inertOnceClosing = (callback: FrameRequestCallback): number => (closing ? 0 : frame(callback))
  globalThis.requestAnimationFrame = inertOnceClosing
  window.requestAnimationFrame = inertOnceClosing
  afterAll(async () => {
    await new Promise((resolve) => wait(resolve, 1))
    closing = true
    await (globalThis as ClosablePage).happyDOM?.abort()
  })
}
