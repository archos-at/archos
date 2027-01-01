import { describe, expect, it } from 'vitest'
import { crowdedOut, type Tick } from './plan-presses'

const tick = (guid: string, x: number, known = true): Tick => ({ guid, at: [x, 0], known, room: false })

describe('ticks that lie on one another', () => {
  it('shows one of them, and every one that stands free', () => {
    const [first, close, free] = [tick('a', 0), tick('b', 9), tick('c', 20)]
    expect([...crowdedOut([first, close, free])]).toEqual([close])
  })

  it('never hides what was not confirmed', () => {
    const [known, one, other] = [tick('a', 0), tick('b', 4, false), tick('c', 5, false)]
    expect([...crowdedOut([known, one, other])]).toEqual([known])
  })
})
