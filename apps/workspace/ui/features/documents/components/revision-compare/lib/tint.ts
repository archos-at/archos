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

/** How far a sheet steps back towards white while its changes stand in colour on it. */
export const SHEET_VEIL = 0.5

/** The newer drawing with only its changes in colour, in place on `newer`: everything else keeps its own ink behind `SHEET_VEIL`, so a cut-out lies unseen on the veiled sheet. */
export function changedInks(older: Uint8ClampedArray, newer: Uint8ClampedArray): void {
  for (let at = 0; at < newer.length; at += 4) {
    const before = darkness(older, at)
    const after = darkness(newer, at)
    const both = Math.min(before, after)
    const kept = after > 0 ? both / after : 0
    for (let channel = 0; channel < 3; channel += 1) {
      newer[at + channel] =
        255 -
        kept * (1 - SHEET_VEIL) * (255 - newer[at + channel]) -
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
