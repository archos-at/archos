// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { enclosedPicks, marqueeRect } from './marquee'

const box = (x0: number, x1: number) => ({ min: { x: x0, y: 0, z: 0 }, max: { x: x1, y: 1, z: 1 } })
const boxes = new Map([
  [1, box(10, 20)],
  [2, box(15, 60)],
  [3, box(30, 40)],
])
const project = (p: { x: number; y: number }) => ({ x: p.x, y: p.y * 10 })

describe('marqueeRect', () => {
  it('orders the corners whichever way the drag went', () => {
    expect(marqueeRect({ x: 50, y: 5 }, { x: 10, y: 40 })).toEqual({ x0: 10, y0: 5, x1: 50, y1: 40 })
  })
})

describe('enclosedPicks', () => {
  const rect = { x0: 0, y0: 0, x1: 45, y1: 20 }
  const boxOf = (id: number) => boxes.get(id) ?? null

  it('keeps only components wholly inside the rectangle', () => {
    expect(enclosedPicks([1, 2, 3], rect, boxOf, project)).toEqual([1, 3])
  })

  it('drops a component with no box or a corner behind the camera', () => {
    expect(enclosedPicks([1, 9], rect, boxOf, project)).toEqual([1])
    expect(enclosedPicks([1], rect, boxOf, () => null)).toEqual([])
  })
})
