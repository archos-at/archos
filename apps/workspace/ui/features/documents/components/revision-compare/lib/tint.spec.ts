import { describe, expect, it } from 'vitest'
import { darkness, DRAWN_ANEW, drawnAnew, NEWER_INK, OLDER_INK, overlayInks, REPLACED } from './tint'

const WIDTH = 60
const HEIGHT = 40
const RASTER = { width: WIDTH, height: HEIGHT, perUnit: 1 }

type Box = readonly [x: number, y: number, w: number, h: number]

function drawing(...boxes: [box: Box, grey: number][]): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(WIDTH * HEIGHT * 4).fill(255)
  for (const [[left, top, w, h], grey] of boxes) {
    for (let y = top; y < top + h; y += 1) for (let x = left; x < left + w; x += 1) pixels.fill(grey, (y * WIDTH + x) * 4, (y * WIDTH + x) * 4 + 3)
  }
  return pixels
}

const WALL: [Box, number] = [[0, 10, 60, 14], 60]
const WINDOW: [Box, number][] = [
  [[20, 10, 20, 14], 255],
  [[20, 10, 20, 1], 0],
  [[20, 23, 20, 1], 0],
  [[20, 17, 20, 1], 0],
  [[20, 10, 1, 14], 0],
  [[39, 10, 1, 14], 0],
]
const cell = (x: number, y: number): number => y * WIDTH + x
const inkAt = (pixels: Uint8ClampedArray, x: number, y: number): number[] => [...pixels.slice(cell(x, y) * 4, cell(x, y) * 4 + 3)]

describe('drawnAnew', () => {
  it('reads a window set into a solid wall as drawn anew, and the wall under it as replaced', () => {
    const marks = drawnAnew(drawing(WALL), drawing(WALL, ...WINDOW), RASTER)
    expect(marks[cell(30, 17)]).toBe(DRAWN_ANEW)
    expect(marks[cell(30, 13)]).toBe(REPLACED)
    expect(marks[cell(5, 17)]).toBe(0)
  })

  it('leaves a wall that is only gone as gone', () => {
    const marks = drawnAnew(drawing(WALL), drawing([[0, 10, 20, 14], 60]), RASTER)
    expect(marks.every((mark) => mark === 0)).toBe(true)
  })

  it('leaves a line both drawings carry alone', () => {
    const line = drawing([[5, 5, 30, 1], 0])
    expect(drawnAnew(line, line, RASTER).every((mark) => mark === 0)).toBe(true)
  })
})

describe('overlayInks', () => {
  it('colours the new window as new, with the wall it replaced barely there', () => {
    const newer = drawing(WALL, ...WINDOW)
    overlayInks(drawing(WALL), newer, RASTER)
    expect(inkAt(newer, 30, 17)).toEqual([...NEWER_INK])
    expect(darkness(newer, cell(30, 13) * 4)).toBeLessThan(0.1)
  })

  it('colours a wall that went in full', () => {
    const newer = drawing()
    overlayInks(drawing([[0, 10, 60, 14], 0]), newer, RASTER)
    expect(inkAt(newer, 30, 17)).toEqual([...OLDER_INK])
  })
})
