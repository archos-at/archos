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

export type SheetInk = (centre: Point, half: number, sheetWidth: number) => number
export const BARE_SHEET: SheetInk = () => 0

export const DOT_HALF = 12
export const PILL_HALF = 13
const GAP = 4
const LESS_NATURAL = 0.015
const HIDES_INK = 4
const PILL_SHARE = 0.5
const MOVING = 0.1
const COVERS_DOT = 2
const TAKEN = 10

/** Where a dot may stand around its place, in the order of preference: -1 before it, 0 at its middle, 1 behind it. */
const SPOTS: readonly Point[] = [
  { x: 0, y: -1 },
  { x: 1, y: 0 },
  { x: -1, y: 0 },
  { x: 1, y: -1 },
  { x: -1, y: -1 },
  { x: 0, y: 1 },
  { x: 1, y: 1 },
  { x: -1, y: 1 },
  { x: 0, y: 0 },
]

const AWAY = DOT_HALF + GAP

const spots = ({ left, top, width, height }: PixelBox): Point[] =>
  SPOTS.map(({ x, y }) => ({ x: left + (width * (x + 1)) / 2 + x * AWAY, y: top + (height * (y + 1)) / 2 + y * AWAY }))

/** The spot as a place within a frame with a border of `border`, so the dot follows its place at any size of the sheet without being measured again. */
export function spotWithin(spot: number, border: number): { left: string; top: string } {
  const along = (side: number): string => `calc(${((side + 1) / 2) * 100}% + ${side * (AWAY + border)}px)`
  const { x, y } = SPOTS[spot]
  return { left: along(x), top: along(y) }
}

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

/** The dot hides the least of the drawing and no other dot; every place is weighed again once all of them stand. */
export function placeDots(boxes: readonly PixelBox[], sheet: SheetSize, inkUnder: InkUnder, pillWidths: readonly number[] = [], before: readonly MarkPlacement[] = []): MarkPlacement[] {
  const widths = boxes.map((_, index) => Math.max(pillWidths[index] ?? 0, PILL_HALF * 2))
  const placed: MarkPlacement[] = []
  const settle = (box: PixelBox, index: number): MarkPlacement => {
    const others = placed.flatMap((place, other) => (other === index ? [] : [{ place, dot: dotBox(place), pill: pillBox(place, widths[other], place.opens) }]))
    const candidates = spots(box).flatMap((spot, rank) => {
      const covered = others.some(({ pill }) => meets(pill, dotBox(spot))) ? COVERS_DOT : 0
      const cost =
        inkUnder(spot, DOT_HALF) * HIDES_INK +
        rank * LESS_NATURAL +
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
