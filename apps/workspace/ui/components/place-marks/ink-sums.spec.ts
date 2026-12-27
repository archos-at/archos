import { describe, expect, it } from 'vitest'
import { inkSums, inkWithin } from './ink-sums'

const sheet = (width: number, height: number, inked: Record<string, [number, number, number]>) => {
  const data = new Uint8ClampedArray(width * height * 4).fill(255)
  for (const [place, colour] of Object.entries(inked)) {
    const [x, y] = place.split(',').map(Number)
    data.set(colour, (y * width + x) * 4)
  }
  return inkSums({ data, width, height })
}

describe('inkWithin', () => {
  const sums = sheet(4, 3, { '1,1': [0, 0, 0], '3,2': [90, 180, 255] })

  it('says which share of a box is drawn on', () => {
    expect(inkWithin(sums, 0, 0, 2, 2)).toBeCloseTo(0.25)
    expect(inkWithin(sums, 0, 0, 1, 3)).toBe(0)
  })

  it('counts a light blue line as ink, and nothing off the sheet', () => {
    expect(inkWithin(sums, 3, 2, 9, 9)).toBeGreaterThan(0.6)
    expect(inkWithin(sums, 8, 8, 9, 9)).toBe(0)
  })
})
