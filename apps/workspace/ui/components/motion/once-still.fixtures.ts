import { vi } from 'vitest'

/** Lets every element in happy-dom count as still opening until `finish` is called, and records where the page scrolls. */
export function withSomethingOpening(): { goTo: ReturnType<typeof vi.fn>; lookedAt: ReturnType<typeof vi.fn>; finish: () => void; restore: () => void } {
  const opened = Promise.withResolvers<void>()
  let opening = [{ playState: 'running', effect: { getComputedTiming: () => ({ endTime: 240 }) }, finished: opened.promise }]
  const lookedAt = vi.fn(() => opening)
  const goTo = vi.fn()
  const scrolls = Element.prototype.scrollIntoView
  Object.assign(Element.prototype, { getAnimations: lookedAt, scrollIntoView: goTo })
  return {
    goTo,
    lookedAt,
    finish: () => {
      opening = []
      opened.resolve()
    },
    restore: () => {
      Reflect.deleteProperty(Element.prototype, 'getAnimations')
      Object.assign(Element.prototype, { scrollIntoView: scrolls })
    },
  }
}
