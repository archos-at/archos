export interface SheetSize {
  width: number
  height: number
}

export interface PixelBox extends SheetSize {
  left: number
  top: number
}

/** The part of a sheet on screen, with the tools that float at its right edge. */
export interface SheetView extends PixelBox {
  tools?: PixelBox | null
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
/** Words over one thing that matters, a label or a pin, cost more than the same ink spread thin. */
const HIDES_MARK = 1
const CUT_OFF = 2
const NARROWEST = 110
const PILL_PADDING = 43
const LINE = 17
/** What each further line of words costs, so that one line wins where it can stand. */
const FURTHER_LINE = 1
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

/** Whether a point lies in a part of the sheet, a dot's half away from its edge. */
export const holds = ({ left, top, width, height }: PixelBox, { x, y }: Point): boolean =>
  x >= left + DOT_HALF && y >= top + DOT_HALF && x <= left + width - DOT_HALF && y <= top + height - DOT_HALF

/** What is free of the view at one height: beside the tools it ends where they begin. */
export function clearAt({ tools, ...view }: SheetView, y: number): PixelBox {
  const beside = tools && y + PILL_HALF > tools.top && y - PILL_HALF < tools.top + tools.height
  return beside ? { ...view, width: Math.max(0, tools.left - view.left) } : view
}

export const seen = (view: SheetView, spot: Point): boolean => holds(clearAt(view, spot.y), spot)

const inside = (point: Point, sheet: SheetSize): boolean => holds({ left: 0, top: 0, ...sheet }, point)

const apart = (a: Point, b: Point): boolean => Math.hypot(a.x - b.x, a.y - b.y) >= DOT_HALF * 2

/** The words beside their dot; where there is no room for one line they take more, down from it. */
function pillBox({ x, y }: Point, words: number, opens: PillSide, room = Infinity): PixelBox & { lines: number } {
  const width = Math.min(words, Math.max(room, NARROWEST))
  const lines = Math.max(1, Math.ceil((words - PILL_PADDING) / Math.max(1, width - PILL_PADDING)))
  return {
    left: opens === 'right' ? x - PILL_HALF : x + PILL_HALF - width,
    top: y - PILL_HALF,
    width,
    height: PILL_HALF * 2 + (lines - 1) * LINE,
    lines,
  }
}

const meets = (a: PixelBox, b: PixelBox): boolean =>
  a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height

function pillCost(pill: PixelBox, own: PixelBox, free: PixelBox, inkUnder: InkUnder): number {
  const steps = Math.max(1, Math.round(pill.width / (PILL_HALF * 2)))
  const rows = Math.max(1, Math.round(pill.height / (PILL_HALF * 2)))
  let ink = 0
  let darkest = 0
  for (let step = 0; step < steps * rows; step += 1) {
    const x = pill.left + (pill.width * ((step % steps) + 0.5)) / steps
    const y = pill.top + (pill.height * (Math.floor(step / steps) + 0.5)) / rows
    const under = inkUnder({ x, y }, PILL_HALF)
    ink += under
    darkest = Math.max(darkest, under)
  }
  const cutOff = Math.max(0, free.left - pill.left) + Math.max(0, pill.left + pill.width - free.left - free.width)
  return (ink / (steps * rows)) * HIDES_INK + darkest * HIDES_MARK + (cutOff > 0 ? CUT_OFF + cutOff / pill.width : 0) + (meets(pill, own) ? 1 : 0)
}

const dotBox = ({ x, y }: Point): PixelBox => ({ left: x - DOT_HALF - 2, top: y - DOT_HALF - 2, width: DOT_HALF * 2 + 4, height: DOT_HALF * 2 + 4 })

const ROUNDS = 3

/**
 * Beside each place, where its dot hides the least of the drawing and none of the other dots, and the side its words open to.
 * A dot placed first may stand where a later one opens, so each is weighed again once all of them stand.
 */
export function placeDots(boxes: readonly PixelBox[], sheet: SheetSize, inkUnder: InkUnder, pillWidths: readonly number[] = [], before: readonly MarkPlacement[] = [], view: SheetView | null = null): MarkPlacement[] {
  const whole = { left: 0, top: 0, ...sheet }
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
        const free = view && seen(view, spot) ? clearAt(view, spot.y) : whole
        const pill = pillBox(spot, widths[index], opens, roomFor(spot, opens, free))
        const covers = others.some(({ dot }) => meets(pill, dot)) ? COVERS_DOT : 0
        const moves = before[index] && (before[index].spot !== rank || before[index].opens !== opens) ? MOVING : 0
        return { place: { ...spot, spot: rank, opens }, cost: cost + covers + moves + (pillCost(pill, box, free, inkUnder) + (pill.lines - 1) * FURTHER_LINE) * PILL_SHARE }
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

/** How wide words may be that open from a dot, before they leave the part of the sheet on screen. */
export function roomFor({ x, y }: Point, opens: PillSide, view: SheetView): number {
  const { left, width } = clearAt(view, y)
  return opens === 'right' ? left + width - (x - PILL_HALF) : x + PILL_HALF - left
}

const EDGE = PILL_HALF + 8

/** Where the edge of the view stands in for a dot that lies outside it, and which way the dot is, in degrees from the right, clockwise. */
export function edgeOf(whole: SheetView, spot: Point): Point & { towards: number; opens: PillSide } {
  const y = Math.min(Math.max(spot.y, whole.top + EDGE), whole.top + whole.height - EDGE)
  const view = clearAt(whole, y)
  const x = Math.min(Math.max(spot.x, view.left + EDGE), view.left + view.width - EDGE)
  const towards = (Math.atan2(spot.y - y, spot.x - x) * 180) / Math.PI
  return { x, y, towards, opens: x > view.left + view.width / 2 ? 'left' : 'right' }
}
