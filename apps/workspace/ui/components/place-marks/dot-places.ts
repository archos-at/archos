export interface SheetSize {
  width: number
  height: number
}

export interface PixelBox extends SheetSize {
  left: number
  top: number
}

export interface Point {
  x: number
  y: number
}

export type PillSide = 'left' | 'right'

export interface MarkPlacement extends Point {
  spot: number
  opens: PillSide
}

/** How much of a square of the sheet is drawn on, 0 for bare paper; both in the sheet's drawn pixels. */
export type InkUnder = (centre: Point, half: number) => number

/** Like `InkUnder`, for the sheet drawn as wide as said. */
export type SheetInk = (centre: Point, half: number, sheetWidth: number) => number
export const BARE_SHEET: SheetInk = () => 0

export const DOT_HALF = 12
export const PILL_HALF = 13
const GAP = 4
/** Ink a later, less natural spot has to save before it wins. */
const RELUCTANCE = 0.015
const HIDES_INK = 4
const PILL_SHARE = 0.5
/** What a better spot has to save before a mark already standing goes there. */
const MOVING = 0.1
const COVERS_DOT = 2
const TAKEN = 10

const spots = ({ left, top, width, height }: PixelBox): Point[] => {
  const away = DOT_HALF + GAP
  const [right, bottom] = [left + width, top + height]
  const [x, y] = [left + width / 2, top + height / 2]
  return [
    { x, y: top - away },
    { x: right + away, y },
    { x: left - away, y },
    { x: right + away, y: top - away },
    { x: left - away, y: top - away },
    { x, y: bottom + away },
    { x: right + away, y: bottom + away },
    { x: left - away, y: bottom + away },
    { x, y },
  ]
}

/** Where a spot chosen for a place lies once the sheet is drawn at another size. */
export const spotOf = (box: PixelBox, spot: number): Point => spots(box)[spot]

const inside = ({ x, y }: Point, sheet: SheetSize): boolean =>
  x >= DOT_HALF && y >= DOT_HALF && x <= sheet.width - DOT_HALF && y <= sheet.height - DOT_HALF

const apart = (a: Point, b: Point): boolean => Math.hypot(a.x - b.x, a.y - b.y) >= DOT_HALF * 2

const pillBox = ({ x, y }: Point, width: number, opens: PillSide): PixelBox => ({
  left: opens === 'right' ? x - PILL_HALF : x + PILL_HALF - width,
  top: y - PILL_HALF,
  width,
  height: PILL_HALF * 2,
})

const meets = (a: PixelBox, b: PixelBox): boolean =>
  a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height

function pillCost(pill: PixelBox, own: PixelBox, sheet: SheetSize, inkUnder: InkUnder): number {
  const steps = Math.max(1, Math.round(pill.width / pill.height))
  let ink = 0
  for (let step = 0; step < steps; step += 1) {
    ink += inkUnder({ x: pill.left + (pill.width * (step + 0.5)) / steps, y: pill.top + PILL_HALF }, PILL_HALF)
  }
  const fits = pill.left >= 0 && pill.left + pill.width <= sheet.width
  return (ink / steps) * HIDES_INK + (fits ? 0 : 2) + (meets(pill, own) ? 1 : 0)
}

const dotBox = ({ x, y }: Point): PixelBox => ({ left: x - DOT_HALF - 2, top: y - DOT_HALF - 2, width: DOT_HALF * 2 + 4, height: DOT_HALF * 2 + 4 })

const ROUNDS = 3

/**
 * Beside each place, where its dot hides the least of the drawing and none of the other dots, and the side its words open to.
 * A dot placed first may stand where a later one opens, so each is weighed again once all of them stand.
 */
export function placeDots(boxes: readonly PixelBox[], sheet: SheetSize, inkUnder: InkUnder, pillWidths: readonly number[] = [], before: readonly MarkPlacement[] = []): MarkPlacement[] {
  const widths = boxes.map((_, index) => Math.max(pillWidths[index] ?? 0, PILL_HALF * 2))
  const placed: MarkPlacement[] = []
  const settle = (box: PixelBox, index: number): MarkPlacement => {
    const others = placed.flatMap((place, other) => (other === index ? [] : [{ place, dot: dotBox(place), pill: pillBox(place, widths[other], place.opens) }]))
    const candidates = spots(box).flatMap((spot, rank) => {
      const covered = others.some(({ pill }) => meets(pill, dotBox(spot))) ? COVERS_DOT : 0
      const cost =
        inkUnder(spot, DOT_HALF) * HIDES_INK +
        rank * RELUCTANCE +
        covered +
        (others.every(({ place }) => apart(place, spot)) ? 0 : TAKEN) +
        (inside(spot, sheet) ? 0 : TAKEN * 2)
      return (['right', 'left'] as const).map((opens) => {
        const pill = pillBox(spot, widths[index], opens)
        const covers = others.some(({ dot }) => meets(pill, dot)) ? COVERS_DOT : 0
        const moves = before[index] && (before[index].spot !== rank || before[index].opens !== opens) ? MOVING : 0
        return { place: { ...spot, spot: rank, opens }, cost: cost + covers + moves + pillCost(pill, box, sheet, inkUnder) * PILL_SHARE }
      })
    })
    return candidates.reduce((best, candidate) => (candidate.cost < best.cost ? candidate : best)).place
  }
  for (let round = 0; round < ROUNDS; round += 1) {
    boxes.forEach((box, index) => {
      placed[index] = settle(box, index)
    })
  }
  return placed
}
