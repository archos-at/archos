import { describe, expect, it } from 'vitest'
import { touchesPart } from './partial-paint'

const ROWS = 10
const rowsOfALongList = {
  isEmpty: (row: number) => row === ROWS,
  minX: () => 0,
  maxX: () => 1,
  minY: (row: number) => (row + 0.1) / ROWS,
  maxY: (row: number) => (row + 0.9) / ROWS,
}
const page = { width: 100, height: 1000 }

describe('painting only a part of a page', () => {
  it('runs the operations that draw inside the part and no others', () => {
    const drawn = touchesPart({ boxes: rowsOfALongList, part: { x: 0, y: 200, width: 100, height: 200 }, page })
    expect(Array.from({ length: ROWS + 1 }, (_, row) => row).filter((row) => drawn?.(row))).toEqual([2, 3])
  })

  it('runs every operation while it is not known where each one draws', () => {
    expect(touchesPart({ boxes: null, part: { x: 0, y: 0, width: 10, height: 10 }, page })).toBeUndefined()
  })
})
