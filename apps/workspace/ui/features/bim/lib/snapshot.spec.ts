// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { MAX_SNAPSHOT_BYTES } from '@/lib/annotations/viewpoint-wire'
import { downsizeSnapshot, fitWithin, pictureFrame, type Raster } from './snapshot'

const raster = (width: number, height: number, sizes: number[]): Raster & { asked: number[][] } => {
  const asked: number[][] = []
  return {
    width,
    height,
    asked,
    toJpeg: async (w, h, quality) => {
      asked.push([w, h, quality])
      const bytes = sizes[asked.length - 1] ?? 0
      return new Blob([new Uint8Array(bytes)], { type: 'image/jpeg' })
    },
  }
}

describe('fitWithin', () => {
  it('scales the longer side down to 1500 px and never up', () => {
    expect(fitWithin(3000, 1500)).toEqual({ width: 1500, height: 750 })
    expect(fitWithin(900, 1800)).toEqual({ width: 750, height: 1500 })
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 })
    expect(fitWithin(0, 0)).toEqual({ width: 0, height: 0 })
  })
})

describe('pictureFrame', () => {
  const stage = { width: 1000, height: 700 }

  it('keeps the whole stage when nothing covers it', () => {
    expect(pictureFrame(stage, { from: 0, to: 1 }, { x: 500, y: 100 })).toEqual({ x: 0, y: 0, ...stage })
  })

  it('leaves out what a panel covers and stays on the stage around the marked spot', () => {
    expect(pictureFrame(stage, { from: 0, to: 0.6 }, { x: 300, y: 100 })).toEqual({ x: 0, y: 0, width: 600, height: 450 })
    expect(pictureFrame(stage, { from: 0, to: 0.6 }, { x: 300, y: 350 }).y).toBe(125)
  })
})

describe('downsizeSnapshot', () => {
  it('draws the capture at most 1500 px wide as a JPEG', async () => {
    const image = raster(2880, 1800, [1000])
    const picture = await downsizeSnapshot('data:image/png;base64,AAAA', async () => image)
    expect(picture?.type).toBe('image/jpeg')
    expect(image.asked).toEqual([[1500, 938, 0.85]])
  })

  it('lowers the quality until the picture fits the wire', async () => {
    const image = raster(1200, 800, [MAX_SNAPSHOT_BYTES + 1, MAX_SNAPSHOT_BYTES + 1, 900])
    const picture = await downsizeSnapshot('data:', async () => image)
    expect(picture?.size).toBe(900)
    expect(image.asked.map(([, , quality]) => quality)).toEqual([0.85, 0.7, 0.55])
  })

  it('is null when no quality fits or the picture cannot be read: the mark is set without one', async () => {
    expect(
      await downsizeSnapshot('data:', async () =>
        raster(1200, 800, [MAX_SNAPSHOT_BYTES + 1, MAX_SNAPSHOT_BYTES + 1, MAX_SNAPSHOT_BYTES + 1])
      )
    ).toBeNull()
    expect(
      await downsizeSnapshot('data:', async () => {
        throw new Error('broken')
      })
    ).toBeNull()
  })
})
