import { describe, expect, test } from 'bun:test'
import copy from '../i18n/pages/firms'
import { trace } from './contours'
import { HEIGHT, HILLS, landscape, LEVELS, raise, summit, WIDTH } from './memory-landscape'

const ground = landscape()

describe('the memory as a landscape', () => {
  test('has a hill for every kind of knowledge the page names', () => {
    for (const { landscape: words } of Object.values(copy)) expect(words.places).toHaveLength(HILLS.length)
  })

  test('puts every name on its own hill, inside the picture', () => {
    for (const hill of HILLS) {
      const [x, y] = summit(ground, hill)
      expect(Math.hypot(x - hill.x, y - hill.y)).toBeLessThan(hill.reach)
      expect(x > 0 && x < WIDTH && y > 0 && y < HEIGHT).toBe(true)
    }
  })

  test('draws no loop too small to read as a line', () => {
    for (const level of LEVELS) {
      for (const line of trace(ground, level)) {
        const across = line.map(([x]) => x)
        expect(Math.max(...across) - Math.min(...across)).toBeGreaterThan(12)
      }
    }
  })

  test('raises the hill under the cursor and leaves the ground as it was', () => {
    const before = ground.values.slice()
    const raised = raise(ground, { ...HILLS[2], rise: 0.8 }, new Float32Array(ground.values.length))
    expect(ground.values).toEqual(before)
    expect(raised.values.every((height, at) => height >= before[at])).toBe(true)
    expect(raised.values.some((height, at) => height > before[at] + 0.7)).toBe(true)
  })
})
