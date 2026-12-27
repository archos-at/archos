import type { FreeSpan } from './free-span'
import { MAX_SNAPSHOT_BYTES, MAX_SNAPSHOT_EDGE_PX } from '@/lib/annotations/viewpoint-wire'

export interface PictureFrame {
  x: number
  y: number
  width: number
  height: number
}

const PICTURE_ASPECT = 4 / 3

/** What the person saw of the model: the span beside the panels, cut to a picture's shape around the marked spot. */
export function pictureFrame(stage: { width: number; height: number }, span: FreeSpan, spot: { x: number; y: number } | null): PictureFrame {
  if (span.from <= 0 && span.to >= 1) return { x: 0, y: 0, ...stage }
  const width = (span.to - span.from) * stage.width
  const height = Math.min(stage.height, width / PICTURE_ASPECT)
  const middle = spot ? spot.y : stage.height / 2
  return { x: span.from * stage.width, y: Math.min(stage.height - height, Math.max(0, middle - height / 2)), width, height }
}

/** JPEG qualities tried in order until the picture fits the wire. */
export const SNAPSHOT_QUALITIES = [0.85, 0.7, 0.55] as const

export function fitWithin(
  width: number,
  height: number,
  max: number = MAX_SNAPSHOT_EDGE_PX
): { width: number; height: number } {
  const longest = Math.max(width, height)
  if (!(longest > 0)) return { width: 0, height: 0 }
  if (longest <= max) return { width: Math.round(width), height: Math.round(height) }
  const scale = max / longest
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}

export interface Raster {
  width: number
  height: number
  toJpeg(width: number, height: number, quality: number): Promise<Blob | null>
}

export type DecodeImage = (dataUrl: string) => Promise<Raster>

/** The renderer's full-size PNG as a JPEG the wire takes, or null: the mark is then set without a picture. */
export async function downsizeSnapshot(
  dataUrl: string,
  decode: DecodeImage = (url) => decodeInBrowser(url)
): Promise<Blob | null> {
  try {
    const raster = await decode(dataUrl)
    const size = fitWithin(raster.width, raster.height)
    if (size.width === 0) return null
    for (const quality of SNAPSHOT_QUALITIES) {
      const blob = await raster.toJpeg(size.width, size.height, quality)
      if (!blob || blob.type !== 'image/jpeg') return null
      if (blob.size <= MAX_SNAPSHOT_BYTES) return blob
    }
    return null
  } catch {
    return null
  }
}

export const decodeInBrowser = (dataUrl: string, frame?: { of: { width: number; height: number }; shows: PictureFrame }): Promise<Raster> =>
  new Promise<Raster>((resolve, reject) => {
    const image = new Image()
    image.onload = () => {
      const scale = frame && frame.of.width > 0 ? image.naturalWidth / frame.of.width : 1
      const shows = frame ? frame.shows : { x: 0, y: 0, width: image.naturalWidth, height: image.naturalHeight }
      resolve({
        width: shows.width * scale,
        height: shows.height * scale,
        toJpeg: (width, height, quality) =>
          new Promise<Blob | null>((done) => {
            const canvas = document.createElement('canvas')
            canvas.width = width
            canvas.height = height
            const context = canvas.getContext('2d')
            if (!context) {
              done(null)
              return
            }
            context.fillStyle = '#ffffff'
            context.fillRect(0, 0, width, height)
            context.drawImage(image, shows.x * scale, shows.y * scale, shows.width * scale, shows.height * scale, 0, 0, width, height)
            canvas.toBlob(done, 'image/jpeg', quality)
          }),
      })
    }
    image.onerror = () => reject(new Error('snapshot could not be decoded'))
    image.src = dataUrl
  })
