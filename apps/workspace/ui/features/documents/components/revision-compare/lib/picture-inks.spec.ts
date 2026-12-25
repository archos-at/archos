/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { inksWhereNoLabelBelongs, overlayPictureInks } from './picture-inks'
import { NEWER_INK, OLDER_INK, UNCHANGED_INK } from './tint'

const row = (...shades: number[]): Uint8ClampedArray => Uint8ClampedArray.from(shades.flatMap((shade) => [shade, shade, shade, 255]))
const laidOver = (older: Uint8ClampedArray, newer: Uint8ClampedArray): number[][] => {
  overlayPictureInks(older, newer, { width: newer.length / 4, height: 1 })
  return Array.from({ length: newer.length / 4 }, (_, cell) => [...newer.slice(cell * 4, cell * 4 + 3)])
}
const PAPER = [255, 255, 255]

describe('two pictures of a page as one drawing', () => {
  it('shows a line that lies half a pixel off in both as one grey line, without a coloured edge', () => {
    expect(laidOver(row(255, 128, 0, 128, 255, 255), row(255, 255, 0, 0, 255, 255))).toEqual([PAPER, PAPER, [...UNCHANGED_INK], [...UNCHANGED_INK], PAPER, PAPER])
  })

  it('weighs a changed figure as a solid block around it, and shared ink lightly', () => {
    const sheet = row(0, 255, 255, 255, 255, 255, 255, 255, 0, 255)
    inksWhereNoLabelBelongs(row(0, 255, 255, 255, 255, 255, 255, 255, 255, 255), sheet, { width: 10, height: 1 })
    const shades = Array.from({ length: 10 }, (_, cell) => sheet[cell * 4])
    expect(shades).toEqual([UNCHANGED_INK[0], 255, 255, 255, 0, 0, 0, 0, 0, 0])
  })

  it('colours a line only one of them carries', () => {
    expect(laidOver(row(0, 255, 255, 255), row(255, 255, 255, 0))).toEqual([[...OLDER_INK], PAPER, PAPER, [...NEWER_INK]])
  })
})

type Box = readonly [x: number, y: number, width: number, height: number]

const WIDTH = 90
const HEIGHT = 60
const WALL: Box = [0, 10, 90, 12]
const at = (x: number, y: number): number => (y * WIDTH + x) * 4

function drawing(...boxes: (readonly [Box, shade: number])[]): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(WIDTH * HEIGHT * 4).fill(255)
  for (const [[left, top, width, height], shade] of boxes) {
    for (let y = top; y < top + height; y += 1) for (let x = left; x < left + width; x += 1) pixels.fill(shade, at(x, y), at(x, y) + 3)
  }
  return pixels
}

const over = (older: Uint8ClampedArray, newer: Uint8ClampedArray): ((x: number, y: number) => number[]) => {
  overlayPictureInks(older, newer, { width: WIDTH, height: HEIGHT })
  return (x, y) => [...newer.slice(at(x, y), at(x, y) + 3)]
}
const bluest = (inkAt: (x: number, y: number) => number[]): number =>
  Math.max(...Array.from({ length: WIDTH * HEIGHT }, (_, cell) => inkAt(cell % WIDTH, Math.floor(cell / WIDTH))).map(([red, , blue]) => blue - red))

describe('an opening set into a wall', () => {
  it('shows a new window as new, without any of the colour for what went', () => {
    const inkAt = over(drawing([WALL, 0]), drawing([WALL, 0], [[30, 10, 30, 12], 255], [[30, 10, 30, 1], 0], [[30, 15, 30, 1], 0], [[30, 21, 30, 1], 0], [[30, 10, 1, 12], 0], [[59, 10, 1, 12], 0]))
    expect(inkAt(45, 15)).toEqual([...NEWER_INK])
    expect(inkAt(10, 15)).toEqual([...UNCHANGED_INK])
    expect(bluest(inkAt)).toBeLessThanOrEqual(UNCHANGED_INK[2] - UNCHANGED_INK[0])
  })

  it('shows a new door as new, though only its leaf and the end of its swing touch the wall', () => {
    const inkAt = over(drawing([WALL, 0]), drawing([WALL, 0], [[30, 10, 30, 12], 255], [[30, 22, 2, 30], 0], [[59, 22, 1, 12], 0]))
    expect(inkAt(30, 40)).toEqual([...NEWER_INK])
    expect(bluest(inkAt)).toBeLessThanOrEqual(UNCHANGED_INK[2] - UNCHANGED_INK[0])
  })

  it('keeps a wall that only went as gone, also with a new line that meets it halfway', () => {
    const inkAt = over(drawing([WALL, 0]), drawing([[45, 22, 1, 20], 0]))
    expect(inkAt(20, 15)).toEqual([...OLDER_INK])
    expect(inkAt(45, 40)).toEqual([...NEWER_INK])
  })
})
