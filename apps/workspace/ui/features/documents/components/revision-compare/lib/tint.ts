export type Rgb = readonly [number, number, number]

export const OLDER_INK: Rgb = [0, 140, 255]
export const NEWER_INK: Rgb = [255, 90, 0]

export const rgbCss = ([r, g, b]: Rgb): string => `rgb(${r} ${g} ${b})`

/** What both revisions share steps back to a grey that still reads, so what changed is what the eye lands on. */
export const UNCHANGED_INK: Rgb = [150, 152, 157]

export const darkness = (pixels: Uint8ClampedArray, at: number): number =>
  1 - (0.299 * pixels[at] + 0.587 * pixels[at + 1] + 0.114 * pixels[at + 2]) / 255

export interface OpeningArea {
  left: number
  top: number
  right: number
  bottom: number
  ink: Rgb
}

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

/** A window set into a hatched wall takes ink away and would read as gone, so what changed inside it takes the colour of the revision that has it. */
export function openingInks(older: Uint8ClampedArray, newer: Uint8ClampedArray, inked: Uint8ClampedArray, width: number, areas: readonly OpeningArea[]): void {
  const height = inked.length / 4 / width
  for (const { left, top, right, bottom, ink } of areas) {
    for (let y = Math.max(0, Math.floor(top)); y < Math.min(height, Math.ceil(bottom)); y += 1) {
      for (let x = Math.max(0, Math.floor(left)); x < Math.min(width, Math.ceil(right)); x += 1) {
        const at = (y * width + x) * 4
        const before = darkness(older, at)
        const after = darkness(newer, at)
        const both = Math.min(before, after)
        const changed = Math.max(before, after) - both
        for (let channel = 0; channel < 3; channel += 1) inked[at + channel] = 255 - both * (255 - UNCHANGED_INK[channel]) - changed * (255 - ink[channel])
      }
    }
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
