import { BARE_SHEET, type SheetInk } from './dot-places'

export interface InkSums {
  width: number
  height: number
  /** At (x, y) the ink of everything above and left of it, so any box is four look-ups. */
  sums: Float64Array
}

/** A coloured line hides as much as a black one, so the strongest channel counts. */
const covered = (data: Uint8ClampedArray, at: number): number => ((255 - Math.min(data[at], data[at + 1], data[at + 2])) * data[at + 3]) / (255 * 255)

export function inkSums({ data, width, height }: Pick<ImageData, 'data' | 'width' | 'height'>): InkSums {
  const stride = width + 1
  const sums = new Float64Array(stride * (height + 1))
  for (let y = 0; y < height; y += 1) {
    let row = 0
    for (let x = 0; x < width; x += 1) {
      row += covered(data, (y * width + x) * 4)
      sums[(y + 1) * stride + x + 1] = sums[y * stride + x + 1] + row
    }
  }
  return { width, height, sums }
}

/** The share of a box that is drawn on, 0 to 1; what lies off the sheet does not count. */
export function inkWithin({ width, height, sums }: InkSums, left: number, top: number, right: number, bottom: number): number {
  const [x0, x1] = [Math.max(0, Math.floor(left)), Math.min(width, Math.ceil(right))]
  const [y0, y1] = [Math.max(0, Math.floor(top)), Math.min(height, Math.ceil(bottom))]
  if (x1 <= x0 || y1 <= y0) return 0
  const at = (x: number, y: number): number => sums[y * (width + 1) + x]
  return (at(x1, y1) - at(x0, y1) - at(x1, y0) + at(x0, y0)) / ((x1 - x0) * (y1 - y0))
}

/** What a sheet of any drawn width hides under a dot, from one reading of it; bare paper where it could not be read. */
export function sheetInk(sums: InkSums | null): SheetInk {
  if (!sums) return BARE_SHEET
  return ({ x, y }, half, sheetWidth) => {
    const ratio = sums.width / sheetWidth
    return inkWithin(sums, (x - half) * ratio, (y - half) * ratio, (x + half) * ratio, (y + half) * ratio)
  }
}
