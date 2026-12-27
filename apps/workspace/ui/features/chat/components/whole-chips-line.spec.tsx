import { describe, expect, it } from 'vitest'
import { chipsThatFit } from './whole-chips-line'

describe('chipsThatFit', () => {
  it('shows every chip when the line holds them all, to the pixel', () => {
    expect(chipsThatFit([100, 100, 100], 312)).toBe(3)
  })

  it('leaves out the chips that would be cut and keeps room for their count', () => {
    expect(chipsThatFit([100, 100, 100], 311)).toBe(2)
    expect(chipsThatFit([100, 100, 100], 255)).toBe(1)
  })

  it('always shows the first, however narrow the line', () => {
    expect(chipsThatFit([300, 100], 120)).toBe(1)
  })
})
