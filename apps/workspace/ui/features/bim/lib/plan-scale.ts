const NICE = [1, 2, 5]

export interface ScaleBar {
  metres: number
  pixels: number
}

/** The longest round length (1, 2 or 5 times a power of ten metres) that fits in `maxPixels` at this zoom. */
export function scaleBar(pixelsPerMetre: number | null, maxPixels = 120): ScaleBar | null {
  if (pixelsPerMetre === null || !Number.isFinite(pixelsPerMetre) || pixelsPerMetre <= 0) return null
  const fits = maxPixels / pixelsPerMetre
  const power = 10 ** Math.floor(Math.log10(fits))
  const metres = [...NICE].reverse().map((step) => step * power).find((length) => length <= fits) ?? power
  return { metres, pixels: metres * pixelsPerMetre }
}
