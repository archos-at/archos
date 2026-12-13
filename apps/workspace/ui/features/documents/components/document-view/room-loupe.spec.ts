import { describe, expect, it } from 'vitest'
import { loupeSource } from './room-loupe'

function picture(left: number, top: number, size: number, pixels: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = pixels
  canvas.height = pixels
  canvas.getBoundingClientRect = () =>
    ({ left, top, width: size, height: size, right: left + size, bottom: top + size, x: left, y: top, toJSON: () => ({}) }) as DOMRect
  return canvas
}

describe('the picture a loupe magnifies', () => {
  it('is the sharp part where it holds the corner, and the whole page elsewhere', () => {
    const page = picture(0, 0, 1000, 1000)
    const sharp = picture(200, 200, 300, 1200)
    expect(loupeSource([page, sharp], 300, 300)?.canvas).toBe(sharp)
    expect(loupeSource([sharp, page], 300, 300)?.canvas).toBe(sharp)
    expect(loupeSource([page, sharp], 800, 800)).toMatchObject({ canvas: page, box: { left: 0, width: 1000 } })
  })

  it('is none where no picture holds the corner, or the one that does is not painted', () => {
    expect(loupeSource([picture(0, 0, 100, 100)], 300, 300)).toBeNull()
    expect(loupeSource([picture(0, 0, 1000, 0)], 300, 300)).toBeNull()
    expect(loupeSource([], 300, 300)).toBeNull()
  })
})
