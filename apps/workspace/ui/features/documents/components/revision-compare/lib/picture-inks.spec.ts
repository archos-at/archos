/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { NEWER_INK, OLDER_INK, overlayPictureInks, UNCHANGED_INK, inksWhereNoLabelBelongs } from './tint'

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
