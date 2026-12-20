import { MAX_SNAPSHOT_BYTES, MAX_SNAPSHOT_EDGE_PX } from '@/lib/annotations/viewpoint-wire'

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
  decode: DecodeImage = decodeInBrowser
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

/** Drawn over white: a JPEG has no alpha. */
export const decodeInBrowser: DecodeImage = (dataUrl) =>
  new Promise<Raster>((resolve, reject) => {
    const image = new Image()
    image.onload = () =>
      resolve({
        width: image.naturalWidth,
        height: image.naturalHeight,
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
            context.drawImage(image, 0, 0, width, height)
            canvas.toBlob(done, 'image/jpeg', quality)
          }),
      })
    image.onerror = () => reject(new Error('snapshot could not be decoded'))
    image.src = dataUrl
  })
