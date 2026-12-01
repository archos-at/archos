import {
  PRODUCT_FEEDBACK_SCREENSHOT_BYTES_MAX,
  PRODUCT_FEEDBACK_SCREENSHOT_TYPES,
} from '@/lib/product-feedback/types'

const MAX_EDGE = 2560

export const SCREENSHOT_ACCEPT = PRODUCT_FEEDBACK_SCREENSHOT_TYPES.join(',')

export function imageFilesOf(files: Iterable<File> | ArrayLike<File> | null | undefined): File[] {
  return Array.from(files ?? []).filter((file) => file.type.startsWith('image/'))
}

function encode(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality))
}

// Drawn onto a canvas and encoded again, so what leaves the browser carries no
// metadata (a phone photo's location) and stays under the server's byte bound.
export async function prepareScreenshot(file: File): Promise<File | null> {
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    return null
  }
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  for (const [type, quality] of [
    ['image/webp', 0.9],
    ['image/jpeg', 0.85],
    ['image/jpeg', 0.7],
  ] as const) {
    const blob = await encode(canvas, type, quality)
    if (blob && blob.type === type && blob.size <= PRODUCT_FEEDBACK_SCREENSHOT_BYTES_MAX) {
      return new File([blob], `screenshot.${type === 'image/webp' ? 'webp' : 'jpg'}`, { type })
    }
  }
  return null
}
