export type Rgb = readonly [number, number, number]

export const OLDER_INK: Rgb = [0, 140, 255]
export const NEWER_INK: Rgb = [255, 90, 0]

export const rgbCss = ([r, g, b]: Rgb): string => `rgb(${r} ${g} ${b})`

export const UNCHANGED_INK: Rgb = [150, 152, 157]

export const darkness = (pixels: Uint8ClampedArray, at: number): number =>
  1 - (0.299 * pixels[at] + 0.587 * pixels[at + 1] + 0.114 * pixels[at + 2]) / 255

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
const REPLACED_INK = 0.15

export const DRAWN_ANEW = 1
export const REPLACED = 2

type Raster = Pick<InkRaster, 'width' | 'height'>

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

function inkParts(before: number, after: number, mark: number): { both: number; gone: number; added: number } {
  const both = mark === DRAWN_ANEW ? 0 : Math.min(before, after)
  const gone = mark === 0 ? before - both : 0
  return { both, gone, added: after - both + (mark === REPLACED ? (before - both) * REPLACED_INK : 0) }
}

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

export const SHEET_VEIL = 0.5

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

export type LayInks = (older: Uint8ClampedArray, newer: Uint8ClampedArray, raster: InkRaster) => void

function mostInkAtOrBeside(ink: Float32Array, { width, height }: Raster): Float32Array<ArrayBuffer> {
  const across = new Float32Array(ink.length)
  const nearby = new Float32Array(ink.length)
  for (let cell = 0; cell < ink.length; cell += 1) {
    const column = cell % width
    across[cell] = Math.max(ink[cell], column > 0 ? ink[cell - 1] : 0, column < width - 1 ? ink[cell + 1] : 0)
  }
  for (let cell = 0; cell < ink.length; cell += 1) {
    const row = Math.floor(cell / width)
    nearby[cell] = Math.max(across[cell], row > 0 ? across[cell - width] : 0, row < height - 1 ? across[cell + width] : 0)
  }
  return nearby
}

interface ChangedInk {
  after: Float32Array
  gone: Float32Array
  added: Float32Array
}

/** Two pictures of a page never fall on each other exactly, so ink within a pixel of the other sheet's ink is the same line. */
function changedInk(older: Uint8ClampedArray, newer: Uint8ClampedArray, raster: Raster): ChangedInk {
  const inkOf = (pixels: Uint8ClampedArray): Float32Array => new Float32Array(pixels.length / 4).map((_, cell) => darkness(pixels, cell * 4))
  const [before, after] = [inkOf(older), inkOf(newer)]
  const [aroundBefore, aroundAfter] = [mostInkAtOrBeside(before, raster), mostInkAtOrBeside(after, raster)]
  return {
    after,
    gone: before.map((ink, cell) => Math.max(0, ink - aroundAfter[cell])),
    added: after.map((ink, cell) => Math.max(0, ink - aroundBefore[cell])),
  }
}

export const overlayPictureInks = (older: Uint8ClampedArray, newer: Uint8ClampedArray, raster: Raster): void => {
  const { after, gone, added } = changedInk(older, newer, raster)
  for (let cell = 0; cell < after.length; cell += 1) {
    for (let channel = 0; channel < 3; channel += 1) {
      newer[cell * 4 + channel] =
        255 -
        (after[cell] - added[cell]) * (255 - UNCHANGED_INK[channel]) -
        gone[cell] * (255 - OLDER_INK[channel]) -
        added[cell] * (255 - NEWER_INK[channel])
    }
    newer[cell * 4 + 3] = 255
  }
}

const KEEPS_CLEAR = 4
const CHANGED = 0.3

export const inksWhereNoLabelBelongs = (older: Uint8ClampedArray, newer: Uint8ClampedArray, raster: Raster): void => {
  const { after, gone, added } = changedInk(older, newer, raster)
  let changed = after.map((_, cell) => Math.max(gone[cell], added[cell]) > CHANGED ? 1 : 0)
  for (let step = 0; step < KEEPS_CLEAR; step += 1) changed = mostInkAtOrBeside(changed, raster)
  for (let cell = 0; cell < after.length; cell += 1) {
    const shade = 255 * (1 - Math.max(changed[cell], after[cell] * (1 - UNCHANGED_INK[0] / 255)))
    newer.set([shade, shade, shade, 255], cell * 4)
  }
}
