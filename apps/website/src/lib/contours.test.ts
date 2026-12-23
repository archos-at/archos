import { describe, expect, test } from 'bun:test'
import { sample, smooth, trace } from './contours'

const cone = sample(40, 40, 5, (x, y) => 100 - Math.hypot(x - 100, y - 100))

describe('contour lines', () => {
  test('close round a hill at the height asked for', () => {
    const lines = trace(cone, 40)
    expect(lines).toHaveLength(1)
    const [line] = lines
    expect(line[0]).toEqual(line[line.length - 1])
    for (const [x, y] of line) expect(Math.abs(Math.hypot(x - 100, y - 100) - 60)).toBeLessThan(0.5)
    expect(smooth(line, 2).endsWith('Z')).toBe(true)
  })

  test('end at the edge where the ground runs out of the picture', () => {
    const slope = sample(10, 10, 10, (x, y) => y + x * 0.2)
    const [line, ...more] = trace(slope, 55)
    expect(more).toHaveLength(0)
    expect([line[0][0], line[line.length - 1][0]].toSorted((a, b) => a - b)).toEqual([0, 100])
    expect(smooth(line).endsWith('Z')).toBe(false)
  })

  test('are absent above the summit', () => {
    expect(trace(cone, 101)).toHaveLength(0)
  })
})
