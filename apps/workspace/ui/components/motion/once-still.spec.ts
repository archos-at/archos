import { afterEach, describe, expect, it, vi } from 'vitest'
import { onceStill } from './once-still'

function rootMoving(...animations: { endTime: number; finished: Promise<unknown> }[]): HTMLElement {
  const root = document.createElement('div')
  root.getAnimations = () =>
    animations.map(({ endTime, finished }) => ({ finished, effect: { getComputedTiming: () => ({ endTime }) } }) as unknown as Animation)
  return root
}

const settled = () => new Promise((resolve) => setTimeout(resolve))

describe('onceStill', () => {
  afterEach(() => vi.restoreAllMocks())

  it('runs at once where nothing moves, a loop included', () => {
    const run = vi.fn()
    onceStill(rootMoving({ endTime: Infinity, finished: new Promise(() => undefined) }), run)
    expect(run).toHaveBeenCalledOnce()
  })

  it('waits for what opens, also when it is interrupted', async () => {
    const run = vi.fn()
    const opening = Promise.withResolvers<void>()
    onceStill(rootMoving({ endTime: 240, finished: opening.promise }), run)
    await settled()
    expect(run).not.toHaveBeenCalled()
    opening.reject(new DOMException('cancelled', 'AbortError'))
    await settled()
    expect(run).toHaveBeenCalledOnce()
  })

  it('leaves it once nobody wants it any more', async () => {
    const run = vi.fn()
    const cancel = onceStill(rootMoving({ endTime: 240, finished: Promise.resolve() }), run)
    cancel()
    await settled()
    expect(run).not.toHaveBeenCalled()
  })
})
