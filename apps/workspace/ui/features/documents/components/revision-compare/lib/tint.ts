export type Rgb = readonly [number, number, number]

export const OLDER_INK: Rgb = [0, 140, 255]
export const NEWER_INK: Rgb = [255, 90, 0]

export const rgbCss = ([r, g, b]: Rgb): string => `rgb(${r} ${g} ${b})`

/** What both revisions share steps back to a grey that still reads, so what changed is what the eye lands on. */
export const UNCHANGED_INK: Rgb = [150, 152, 157]

export const darkness = (pixels: Uint8ClampedArray, at: number): number =>
  1 - (0.299 * pixels[at] + 0.587 * pixels[at + 1] + 0.114 * pixels[at + 2]) / 255

/** Lays two drawings of one size over each other, in place on `newer`: ink both carry in grey, ink only one carries in its colour. */
export function overlayInks(older: Uint8ClampedArray, newer: Uint8ClampedArray): void {
  for (let at = 0; at < newer.length; at += 4) {
    const before = darkness(older, at)
    const after = darkness(newer, at)
    const both = Math.min(before, after)
    for (let channel = 0; channel < 3; channel += 1) {
      newer[at + channel] =
        255 -
        both * (255 - UNCHANGED_INK[channel]) -
        (before - both) * (255 - OLDER_INK[channel]) -
        (after - both) * (255 - NEWER_INK[channel])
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

export type LayInks = (older: Uint8ClampedArray, newer: Uint8ClampedArray, raster: { width: number; height: number }) => void

function mostInkAtOrBeside(ink: Float32Array, { width, height }: { width: number; height: number }): Float32Array<ArrayBuffer> {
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
function changedInk(older: Uint8ClampedArray, newer: Uint8ClampedArray, raster: { width: number; height: number }): ChangedInk {
  const inkOf = (pixels: Uint8ClampedArray): Float32Array => new Float32Array(pixels.length / 4).map((_, cell) => darkness(pixels, cell * 4))
  const [before, after] = [inkOf(older), inkOf(newer)]
  const [aroundBefore, aroundAfter] = [mostInkAtOrBeside(before, raster), mostInkAtOrBeside(after, raster)]
  return {
    after,
    gone: before.map((ink, cell) => Math.max(0, ink - aroundAfter[cell])),
    added: after.map((ink, cell) => Math.max(0, ink - aroundBefore[cell])),
  }
}

export const overlayPictureInks: LayInks = (older, newer, raster) => {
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

export const inksWhereNoLabelBelongs: LayInks = (older, newer, raster) => {
  const { after, gone, added } = changedInk(older, newer, raster)
  let changed = after.map((_, cell) => Math.max(gone[cell], added[cell]) > CHANGED ? 1 : 0)
  for (let step = 0; step < KEEPS_CLEAR; step += 1) changed = mostInkAtOrBeside(changed, raster)
  for (let cell = 0; cell < after.length; cell += 1) {
    const shade = 255 * (1 - Math.max(changed[cell], after[cell] * (1 - UNCHANGED_INK[0] / 255)))
    newer.set([shade, shade, shade, 255], cell * 4)
  }
}
