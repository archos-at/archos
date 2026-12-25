import type { PDFPageProxy } from 'pdfjs-dist'
import { isCoarsePointer } from '@/components/ui/overlay-focus'
import { maxCanvasPixels, rasterFor, type Box } from './pdf-raster'

/** Paints `crop` (page units at scale 1) onto the canvas, `width` CSS pixels wide. */
export async function renderCrop(options: {
  page: PDFPageProxy
  canvas: HTMLCanvasElement
  crop: Box
  width: number
  signal: AbortSignal
}): Promise<void> {
  const { page, canvas, crop, width, signal } = options
  const scale = width / crop.width
  const raster = rasterFor({
    width,
    height: crop.height * scale,
    dpr: typeof window === 'undefined' ? 1 : window.devicePixelRatio,
    maxPixels: maxCanvasPixels(isCoarsePointer()),
  })
  const pixels = scale * raster.ratio
  const viewport = page.getViewport({ scale: pixels, offsetX: -crop.x * pixels, offsetY: -crop.y * pixels })
  canvas.width = raster.width
  canvas.height = raster.height
  const render = page.render({ canvas, viewport })
  signal.addEventListener('abort', () => render.cancel(), { once: true })
  await render.promise
}
