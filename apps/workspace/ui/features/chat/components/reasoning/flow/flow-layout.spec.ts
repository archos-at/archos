// @vitest-environment node
// @disk-inputs: ../../contracts/wire/v2/**, ../contracts/wire/v2, contracts/wire/v2
import { describe, test, expect } from 'vitest'
import { planFan } from './flow-layout'
import { DESKTOP_W } from './reasoning-flow.fixtures'

describe('planFan — sources pack into columns, never a forced single column', () => {
  test('REGRESSION: more sources than fit widen into stacked columns — not one vertical chain', () => {
    const fan = planFan(DESKTOP_W, 8)
    expect(fan.columns.length).toBeGreaterThan(1)
    expect(fan.grouped).toBe(false)
    expect(fan.columns.flat()).toEqual([0, 1, 2, 3, 4, 5, 6, 7])
  })

  test('the fan never overflows the container width', () => {
    for (const width of [280, 340, 460, 680, 900]) {
      for (const n of [1, 3, 5, 9]) {
        const fan = planFan(width, n)
        const fanW = fan.columns.length * fan.colW + (fan.columns.length - 1) * fan.gap
        expect(fan.fanX + fanW).toBeLessThanOrEqual(fan.contentW)
      }
    }
  })
})
