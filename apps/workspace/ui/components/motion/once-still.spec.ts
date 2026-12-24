import { afterEach, describe, expect, it, vi } from 'vitest'
import { onceStill } from './once-still'

type Movement = { endTime: number; playState: AnimationPlayState; finished: Promise<unknown> }

function rootMoving(...movements: Movement[]): HTMLElement {
  const root = document.createElement('div')
  root.getAnimations = () =>
    movements.map(({ endTime, playState, finished }) => ({ playState, finished, effect: { getComputedTiming: () => ({ endTime }) } }) as unknown as Animation)
  return root
}

function opening(): Movement & { end: (how?: 'interrupted') => void } {
  const { promise, resolve, reject } = Promise.withResolvers<void>()
  const movement = {
    endTime: 240,
    playState: 'running' as AnimationPlayState,
    finished: promise,
    end: (how?: 'interrupted') => {
      movement.playState = how ? 'idle' : 'finished'
      if (how) reject(new DOMException('cancelled', 'AbortError'))
      else resolve()
    },
  }
  return movement
}

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)))

describe('onceStill', () => {
  afterEach(() => vi.restoreAllMocks())

  it('runs in the next frame where nothing comes to an end, a loop included', async () => {
    const run = vi.fn()
    onceStill(rootMoving({ endTime: Infinity, playState: 'running', finished: new Promise(() => undefined) }), run)
    await nextFrame()
    expect(run).toHaveBeenCalledOnce()
  })

  it.each([undefined, 'interrupted'] as const)('waits for what opens (%s)', async (how) => {
    const run = vi.fn()
    const row = opening()
    onceStill(rootMoving(row), run)
    await nextFrame()
    expect(run).not.toHaveBeenCalled()
    row.end(how)
    await nextFrame()
    expect(run).toHaveBeenCalledOnce()
  })

  it('waits on for what started to open meanwhile', async () => {
    const run = vi.fn()
    const [chevron, body] = [opening(), opening()]
    onceStill(rootMoving(chevron, body), run)
    await nextFrame()
    chevron.end()
    await nextFrame()
    expect(run).not.toHaveBeenCalled()
    body.end()
    await nextFrame()
    expect(run).toHaveBeenCalledOnce()
  })

  it('leaves it once nobody wants it any more', async () => {
    const run = vi.fn()
    const row = opening()
    const cancel = onceStill(rootMoving(row), run)
    await nextFrame()
    cancel()
    row.end()
    await nextFrame()
    expect(run).not.toHaveBeenCalled()
  })
})
