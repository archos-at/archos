import { describe, expect, test } from 'bun:test'
import { HEIGHT, kept, passing, STREAMS, WIDTH } from './sealed-field'

const places = (path: string): [number, number][] =>
  [...path.matchAll(/(-?\d+) (-?\d+)/g)].map(([, x, y]) => [Number(x), Number(y)])
const inland = places(kept())
const shore = {
  left: Math.min(...inland.map(([x]) => x)),
  right: Math.max(...inland.map(([x]) => x)),
  top: Math.min(...inland.map(([, y]) => y)),
  bottom: Math.max(...inland.map(([, y]) => y)),
}

describe('the sealed field', () => {
  test('lets no line from outside onto the island', () => {
    const [cx, cy] = [(shore.left + shore.right) / 2, (shore.top + shore.bottom) / 2]
    const [across, down] = [(shore.right - shore.left) / 2, (shore.bottom - shore.top) / 2]
    const outside = passing().flatMap(places)
    expect(outside.length).toBeGreaterThan(200)
    for (const [x, y] of outside) expect(Math.hypot((x - cx) / across, (y - cy) / down)).toBeGreaterThan(1)
  })

  test('closes every line of the island', () => {
    expect(kept().match(/M/g)!.length).toBe(kept().match(/Z/g)!.length)
  })

  test('runs from edge to edge in every stream', () => {
    expect(passing()).toHaveLength(STREAMS)
    for (const stream of passing()) {
      const across = places(stream).map(([x]) => x)
      expect(Math.min(...across)).toBe(0)
      expect(Math.max(...across)).toBe(WIDTH)
    }
    expect(places(passing().join('')).every(([, y]) => y >= 0 && y <= HEIGHT)).toBe(true)
  })
})
