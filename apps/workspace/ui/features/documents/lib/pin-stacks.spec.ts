import { describe, expect, it } from 'vitest'
import { pinStacks } from './pin-stacks'

const pin = (number: number, x: number, y = 0.5) => ({ id: `ann_${number}`, number, x, y })

describe('pinStacks', () => {
  const wall = [pin(24, 0.51), pin(23, 0.5), pin(18, 0.2), pin(25, 0.515)]

  it('stacks neighbours that would cover each other once the sheet is small, led by the lowest number', () => {
    const { stacks, stacked } = pinStacks(wall, { width: 600, height: 400 }, new Set())
    expect(stacks.map((stack) => stack.map((each) => each.number))).toEqual([[23, 24, 25]])
    expect(stacked.has('ann_18')).toBe(false)
  })

  it('stands them apart once zoomed in far enough', () => {
    expect(pinStacks(wall, { width: 4000, height: 3000 }, new Set()).stacks).toEqual([])
  })

  it('never stacks the pin that is open', () => {
    const { stacks } = pinStacks(wall, { width: 600, height: 400 }, new Set(['ann_24']))
    expect(stacks.map((stack) => stack.map((each) => each.number))).toEqual([[23, 25]])
  })
})
