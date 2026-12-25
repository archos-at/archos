export type Rgb = readonly [number, number, number]

export const OLDER_INK: Rgb = [0, 140, 255]
export const NEWER_INK: Rgb = [255, 90, 0]

export const rgbCss = ([r, g, b]: Rgb): string => `rgb(${r} ${g} ${b})`

/** What both revisions share steps back to a grey that still reads, so what changed is what the eye lands on. */
export const UNCHANGED_INK: Rgb = [150, 152, 157]

export const darkness = (pixels: Uint8ClampedArray, at: number): number =>
  1 - (0.299 * pixels[at] + 0.587 * pixels[at + 1] + 0.114 * pixels[at + 2]) / 255

/** A drawing's raster, and how many of its pixels one unit of the sheet takes. */
export interface InkRaster {
  width: number
  height: number
  perUnit: number
}

const INK = 0.3
/** In sheet units: the widest line, the least solid, and the widest gap between two new lines that still belongs to what they draw. */
const LINE = 3
const SOLID = 5
const GAP = 12
/** How strongly the area something new took from a solid is coloured as new. */
const REPLACED_INK = 0.15

export const DRAWN_ANEW = 1
export const REPLACED = 2

type Raster = Pick<InkRaster, 'width' | 'height'>

/** For every inked pixel, the length of the shorter of the two runs of ink through it: a line's width, a solid's depth. */
function inkDepth(pixels: Uint8ClampedArray, { width, height }: Raster): Uint16Array {
  const depth = new Uint16Array(width * height)
  const walk = (lines: number, length: number, step: number, next: number, keep: (cell: number, run: number) => void): void => {
    for (let line = 0; line < lines; line += 1) {
      let run = 0
      for (let along = 0; along <= length; along += 1) {
        const cell = line * next + along * step
        if (along < length && darkness(pixels, cell * 4) > INK) {
          run += 1
          continue
        }
        for (let back = 1; back <= run; back += 1) keep(cell - back * step, run)
        run = 0
      }
    }
  }
  walk(height, width, 1, width, (cell, run) => {
    depth[cell] = run
  })
  walk(width, height, width, 1, (cell, run) => {
    depth[cell] = Math.min(depth[cell], run)
  })
  return depth
}

/** Where the newer drawing draws something new: its new lines, also those that run where a solid stood, and the ink between them that they took the place of. */
export function drawnAnew(older: Uint8ClampedArray, newer: Uint8ClampedArray, { width, height, perUnit }: InkRaster): Uint8Array {
  const marks = new Uint8Array(width * height)
  const before = inkDepth(older, { width, height })
  const after = inkDepth(newer, { width, height })
  let changed = false
  for (let cell = 0; cell < marks.length; cell += 1) {
    if (after[cell] === 0 || after[cell] > LINE * perUnit || (before[cell] > 0 && before[cell] < SOLID * perUnit)) continue
    marks[cell] = DRAWN_ANEW
    changed = true
  }
  if (!changed) return marks
  const close = (lines: number, length: number, step: number, next: number): void => {
    for (let line = 0; line < lines; line += 1) {
      let last = -Infinity
      for (let along = 0; along < length; along += 1) {
        const cell = line * next + along * step
        if (marks[cell] !== DRAWN_ANEW) continue
        if (along - last <= GAP * perUnit) {
          for (let between = cell - (along - last - 1) * step; between < cell; between += step) if (after[between] === 0) marks[between] = REPLACED
        }
        last = along
      }
    }
  }
  close(height, width, 1, width)
  close(width, height, width, 1)
  return marks
}

/** What both drawings carry at a pixel, what only the older one does and what only the newer one. */
function inkParts(before: number, after: number, mark: number): { both: number; gone: number; added: number } {
  const both = mark === DRAWN_ANEW ? 0 : Math.min(before, after)
  const gone = mark === 0 ? before - both : 0
  return { both, gone, added: after - both + (mark === REPLACED ? (before - both) * REPLACED_INK : 0) }
}

/** Lays two drawings of one size over each other, in place on `newer`: ink both carry in grey, ink only one carries in its colour. */
export function overlayInks(older: Uint8ClampedArray, newer: Uint8ClampedArray, raster: InkRaster): void {
  const marks = drawnAnew(older, newer, raster)
  for (let at = 0; at < newer.length; at += 4) {
    const { both, gone, added } = inkParts(darkness(older, at), darkness(newer, at), marks[at / 4])
    for (let channel = 0; channel < 3; channel += 1) {
      newer[at + channel] =
        255 -
        both * (255 - UNCHANGED_INK[channel]) -
        gone * (255 - OLDER_INK[channel]) -
        added * (255 - NEWER_INK[channel])
    }
    newer[at + 3] = 255
  }
}

/** How far a sheet steps back towards white while its changes stand in colour on it. */
export const SHEET_VEIL = 0.5

/** The newer drawing with only its changes in colour, in place on `newer`: everything else keeps its own ink behind `SHEET_VEIL`, so a cut-out lies unseen on the veiled sheet. */
export function changedInks(older: Uint8ClampedArray, newer: Uint8ClampedArray, raster: InkRaster): void {
  const marks = drawnAnew(older, newer, raster)
  for (let at = 0; at < newer.length; at += 4) {
    const after = darkness(newer, at)
    const { both, gone, added } = inkParts(darkness(older, at), after, marks[at / 4])
    const kept = after > 0 ? both / after : 0
    for (let channel = 0; channel < 3; channel += 1) {
      newer[at + channel] =
        255 -
        kept * (1 - SHEET_VEIL) * (255 - newer[at + channel]) -
        gone * (255 - OLDER_INK[channel]) -
        added * (255 - NEWER_INK[channel])
    }
    newer[at + 3] = 255
  }
}

export const PAPER: Rgb = [255, 255, 255]
export const PAPER_INK: Rgb = [31, 32, 35]
export const MARK_INK: Rgb = PAPER_INK

export function paperVariables(): Record<`--${string}`, string> {
  return {
    '--compare-paper': rgbCss(PAPER),
    '--compare-paper-ink': rgbCss(PAPER_INK),
    '--compare-mark': rgbCss(MARK_INK),
  }
}
