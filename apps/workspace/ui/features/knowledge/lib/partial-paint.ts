import type { PDFPageProxy } from 'pdfjs-dist'
import type { Box } from './pdf-raster'

type RecordedBoxes = Pick<NonNullable<PDFPageProxy['recordedBBoxes']>, 'isEmpty' | 'minX' | 'minY' | 'maxX' | 'maxY'>

export function touchesPart(options: {
  boxes: RecordedBoxes | null
  part: Box
  page: { width: number; height: number }
}): ((operation: number) => boolean) | undefined {
  const { boxes, part, page } = options
  if (!boxes) return undefined
  const left = part.x / page.width
  const top = part.y / page.height
  const right = (part.x + part.width) / page.width
  const bottom = (part.y + part.height) / page.height
  return (operation) =>
    !boxes.isEmpty(operation) &&
    boxes.minX(operation) <= right &&
    boxes.maxX(operation) >= left &&
    boxes.minY(operation) <= bottom &&
    boxes.maxY(operation) >= top
}
