import { darkness, NEWER_INK, OLDER_INK, UNCHANGED_INK } from './tint'

interface Raster {
  width: number
  height: number
}

export type LayInks = (older: Uint8ClampedArray, newer: Uint8ClampedArray, raster: Raster) => void

type Ink = Uint8Array<ArrayBuffer>

const FULL = 255

function mostInkAtOrBeside(ink: Ink, { width, height }: Raster): Ink {
  const across = new Uint8Array(ink.length)
  const nearby = new Uint8Array(ink.length)
  const widen = (from: Ink, to: Ink, step: number, first: number, end: number) => {
    for (let cell = first; cell < end; cell += 1) {
      let most = from[cell]
      if (from[cell - step] > most) most = from[cell - step]
      if (from[cell + step] > most) most = from[cell + step]
      to[cell] = most
    }
  }
  for (let start = 0; start < ink.length; start += width) {
    widen(ink, across, 1, start + 1, start + width - 1)
    across[start] = Math.max(ink[start], width > 1 ? ink[start + 1] : 0)
    const last = start + width - 1
    across[last] = Math.max(ink[last], width > 1 ? ink[last - 1] : 0)
  }
  widen(across, nearby, width, 0, width * height)
  return nearby
}

interface ChangedInk {
  before: Ink
  after: Ink
  gone: Ink
  added: Ink
}

/** Two pictures of a page never fall on each other exactly, so ink within a pixel of the other sheet's ink is the same line. */
function changedInk(older: Uint8ClampedArray, newer: Uint8ClampedArray, raster: Raster): ChangedInk {
  const inkOf = (pixels: Uint8ClampedArray): Ink => {
    const ink = new Uint8Array(pixels.length / 4)
    for (let cell = 0; cell < ink.length; cell += 1) ink[cell] = Math.round(darkness(pixels, cell * 4) * FULL)
    return ink
  }
  const beyond = (ink: Ink, other: Ink): Ink => {
    const rest = new Uint8Array(ink.length)
    for (let cell = 0; cell < ink.length; cell += 1) if (ink[cell] > other[cell]) rest[cell] = ink[cell] - other[cell]
    return rest
  }
  const [before, after] = [inkOf(older), inkOf(newer)]
  return { before, after, gone: beyond(before, mostInkAtOrBeside(after, raster)), added: beyond(after, mostInkAtOrBeside(before, raster)) }
}

const INK = 0.3 * FULL
const LEAST_SOLID = 6
const THIN = 1 / 3
const TOUCHES = 3
const END_TO_END = 0.8
const REPLACED_INK = 0.15

function shorterRunThrough(ink: Ink, { width }: Raster): Uint16Array {
  const across = new Uint16Array(ink.length)
  const down = new Uint16Array(ink.length)
  for (let cell = 0; cell < ink.length; cell += 1) {
    if (ink[cell] <= INK) continue
    across[cell] = (cell % width > 0 ? across[cell - 1] : 0) + 1
    down[cell] = (cell >= width ? down[cell - width] : 0) + 1
  }
  for (let cell = ink.length - 1; cell >= 0; cell -= 1) {
    if (ink[cell] <= INK) continue
    if (cell % width < width - 1 && across[cell + 1] > 0) across[cell] = across[cell + 1]
    if (down[cell + width] > 0) down[cell] = down[cell + width]
  }
  for (let cell = 0; cell < ink.length; cell += 1) if (down[cell] < across[cell]) across[cell] = down[cell]
  return across
}

function goneSolids(before: Uint16Array, after: Uint16Array, { width, height }: Raster): number[][] {
  const open = new Uint8Array(before.length)
  for (let cell = 0; cell < open.length; cell += 1) if (before[cell] >= LEAST_SOLID && after[cell] <= before[cell] * THIN) open[cell] = 1
  const pieces: number[][] = []
  for (let start = 0; start < open.length; start += 1) {
    if (!open[start]) continue
    const piece = [start]
    open[start] = 0
    for (let next = 0; next < piece.length; next += 1) {
      const cell = piece[next]
      const column = cell % width
      for (const beside of [column > 0 ? cell - 1 : -1, column < width - 1 ? cell + 1 : -1, cell - width, cell + width]) {
        if (beside < 0 || beside >= width * height || !open[beside]) continue
        open[beside] = 0
        piece.push(beside)
      }
    }
    pieces.push(piece)
  }
  return pieces
}

class Extent {
  private left = Infinity
  private right = -Infinity
  private top = Infinity
  private bottom = -Infinity

  take(column: number, row: number): void {
    this.left = Math.min(this.left, column)
    this.right = Math.max(this.right, column)
    this.top = Math.min(this.top, row)
    this.bottom = Math.max(this.bottom, row)
  }

  get across(): number {
    return this.right - this.left + 1
  }

  get down(): number {
    return this.bottom - this.top + 1
  }
}

/** A window or a door set into a wall is new, not a wall that went: thin lines drawn from one end of the opening to the other say so. Measured against the wall itself, since a picture does not tell its paper size. */
function openingsAsNew(ink: ChangedInk, raster: Raster): ChangedInk {
  const { width, height } = raster
  const [before, after] = [shorterRunThrough(ink.before, raster), shorterRunThrough(ink.after, raster)]
  const [gone, added] = [ink.gone.slice(), ink.added.slice()]
  const around = (piece: readonly number[], reach: number, visit: (cell: number, column: number, row: number) => void) => {
    for (const cell of piece) {
      const [column, row] = [cell % width, Math.floor(cell / width)]
      for (let y = Math.max(0, row - reach); y <= Math.min(height - 1, row + reach); y += 1) {
        for (let x = Math.max(0, column - reach); x <= Math.min(width - 1, column + reach); x += 1) visit(y * width + x, x, y)
      }
    }
  }
  for (const piece of goneSolids(before, after, raster)) {
    const line = before[piece[0]] * THIN
    const [opening, drawn] = [new Extent(), new Extent()]
    around(piece, 0, (_, column, row) => opening.take(column, row))
    around(piece, TOUCHES, (cell, column, row) => {
      if (after[cell] > 0 && after[cell] <= line && (before[cell] === 0 || before[cell] >= LEAST_SOLID)) drawn.take(column, row)
    })
    const along = opening.across >= opening.down ? 'across' : 'down'
    if (drawn[along] < opening[along] * END_TO_END) continue
    around(piece, 1, (cell) => {
      if (after[cell] > line) return
      gone[cell] = 0
      added[cell] = Math.max(ink.after[cell], ink.before[cell] * REPLACED_INK)
    })
  }
  return { ...ink, gone, added }
}

export const overlayPictureInks: LayInks = (older, newer, raster) => {
  const { after, gone, added } = openingsAsNew(changedInk(older, newer, raster), raster)
  newer.fill(FULL)
  for (let cell = 0; cell < after.length; cell += 1) {
    if (after[cell] === 0 && gone[cell] === 0 && added[cell] === 0) continue
    const shared = Math.max(0, after[cell] - added[cell]) / FULL
    for (let channel = 0; channel < 3; channel += 1) {
      newer[cell * 4 + channel] =
        FULL -
        shared * (FULL - UNCHANGED_INK[channel]) -
        (gone[cell] / FULL) * (FULL - OLDER_INK[channel]) -
        (added[cell] / FULL) * (FULL - NEWER_INK[channel])
    }
  }
}

const KEEPS_CLEAR = 4
const CHANGED = 0.3 * FULL
const SHARED_WEIGHT = 1 - UNCHANGED_INK[0] / FULL

export const inksWhereNoLabelBelongs: LayInks = (older, newer, raster) => {
  const { after, gone, added } = changedInk(older, newer, raster)
  let changed: Ink = new Uint8Array(after.length)
  for (let cell = 0; cell < after.length; cell += 1) if (gone[cell] > CHANGED || added[cell] > CHANGED) changed[cell] = FULL
  for (let step = 0; step < KEEPS_CLEAR; step += 1) changed = mostInkAtOrBeside(changed, raster)
  newer.fill(FULL)
  for (let cell = 0; cell < after.length; cell += 1) {
    const weight = Math.max(changed[cell], after[cell] * SHARED_WEIGHT)
    if (weight > 0) newer.fill(FULL - weight, cell * 4, cell * 4 + 3)
  }
}
