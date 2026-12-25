import { describe, expect, test } from 'bun:test'
import { grownRings, RINGS, rings } from './growth-rings'

describe('the rings a memory grows', () => {
  test('are closed lines, each reaching further than the one before', () => {
    const drawn = rings()
    expect(drawn).toHaveLength(RINGS)
    const reach = drawn.map((ring) => Math.max(...[...ring.matchAll(/(-?[\d.]+) -?[\d.]+/g)].map(([, x]) => Number(x))))
    expect(reach.every((x, i) => i === 0 || x > reach[i - 1])).toBe(true)
    expect(drawn.every((ring) => ring.endsWith('Z'))).toBe(true)
  })

  test('come one by one while the section passes, and all of them before it leaves', () => {
    expect(grownRings(0)).toBe(0)
    expect(grownRings(0.16)).toBe(1)
    expect(grownRings(0.5)).toBe(RINGS)
    expect(grownRings(1)).toBe(RINGS)
    const steps = Array.from({ length: 200 }, (_, i) => grownRings(i / 200))
    expect(steps.every((grown, i) => i === 0 || (grown >= steps[i - 1] && grown - steps[i - 1] <= 1))).toBe(true)
  })
})
