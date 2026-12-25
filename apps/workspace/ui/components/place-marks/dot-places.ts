export interface SheetSize {
  width: number
  height: number
}

export interface PixelBox extends SheetSize {
  left: number
  top: number
}

export interface SheetView extends PixelBox {
  tools?: PixelBox | null
}

export interface Point {
  x: number
  y: number
}

export type PillSide = 'left' | 'right'

export type PillGrowth = 'up' | 'down'

export interface MarkPlacement extends Point {
  spot: number
  opens: PillSide
  grows: PillGrowth
}

export type InkUnder = (centre: Point, half: number) => number

export type SheetInk = (centre: Point, half: number, sheetWidth: number) => number
export const BARE_SHEET: SheetInk = () => 0

export const DOT_HALF = 12
export const PILL_HALF = 13
const GAP = 4
const LESS_NATURAL = 0.015
const HIDES_INK = 4
const NAMELESS_AT_A_CORNER = 0.3
const AT_A_CORNER: ReadonlySet<number> = new Set([3, 4, 6, 7])
const PILL_SHARE = 0.5
const HIDES_MARK = 1.8
const CUT_OFF = 2
const HIDES_OWN_PLACE = 6
const NARROWEST = 110
const STAYS_ON_ONE_LINE = 216
const CUTS_ONE_LINE = 12
const PILL_PADDING = 43
const LINE = 17
const FURTHER_LINE = 1
export const MOST_LINES = 3
const CUTS_WORDS = 4
const LOST_AT_A_WRAP = 20
const MOVING = 0.6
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

export const spotOf = (box: PixelBox, spot: number): Point => spots(box)[spot]

/** The spot as a place within a frame with a border of `border`, so the dot follows its place at any size of the sheet without being measured again. */
export function spotWithin(spot: number, border: number): { left: string; top: string } {
  const along = (side: number): string => `calc(${((side + 1) / 2) * 100}% + ${side * (AWAY + border)}px)`
  const { x, y } = SPOTS[spot]
  return { left: along(x), top: along(y) }
}

export const holds = ({ left, top, width, height }: PixelBox, { x, y }: Point): boolean =>
  x >= left + DOT_HALF && y >= top + DOT_HALF && x <= left + width - DOT_HALF && y <= top + height - DOT_HALF

export function clearAt({ tools, ...view }: SheetView, y: number): PixelBox {
  const beside = tools && y + PILL_HALF > tools.top && y - PILL_HALF < tools.top + tools.height
  return beside ? { ...view, width: Math.max(0, tools.left - view.left) } : view
}

export const seen = (view: SheetView, spot: Point): boolean => holds(clearAt(view, spot.y), spot)

const inside = (point: Point, sheet: SheetSize): boolean => holds({ left: 0, top: 0, ...sheet }, point)

const apart = (a: Point, b: Point): boolean => Math.hypot(a.x - b.x, a.y - b.y) >= DOT_HALF * 2

function pillBox({ x, y }: Point, words: number, opens: PillSide, room = Infinity, grows: PillGrowth = 'down'): PixelBox & { lines: number } {
  const width = Math.min(words, Math.max(room, words <= STAYS_ON_ONE_LINE ? words : NARROWEST))
  const lines = width >= words ? 1 : Math.max(2, Math.ceil((words - PILL_PADDING) / Math.max(1, width - PILL_PADDING - LOST_AT_A_WRAP)))
  return {
    left: opens === 'right' ? x - PILL_HALF : x + PILL_HALF - width,
    top: y - PILL_HALF - (grows === 'up' ? (lines - 1) * LINE : 0),
    width,
    height: PILL_HALF * 2 + (lines - 1) * LINE,
    lines,
  }
}

const meets = (a: PixelBox, b: PixelBox): boolean =>
  a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height

function pillCost(pill: ReturnType<typeof pillBox>, own: PixelBox, free: PixelBox, inkUnder: InkUnder): number {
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
  const cutOff =
    Math.max(0, free.left - pill.left) +
    Math.max(0, pill.left + pill.width - free.left - free.width) +
    Math.max(0, free.top - pill.top) +
    Math.max(0, pill.top + pill.height - free.top - free.height)
  return (ink / (steps * rows)) * HIDES_INK + darkest * HIDES_MARK + (cutOff > 0 ? (pill.width <= STAYS_ON_ONE_LINE && pill.lines === 1 ? CUTS_ONE_LINE : CUT_OFF) + cutOff / pill.width : 0) + (meets(pill, own) ? HIDES_OWN_PLACE : 0)
}

const linesCost = (lines: number): number => (lines - 1) * FURTHER_LINE + (lines > MOST_LINES ? CUTS_WORDS : 0)

const dotBox = ({ x, y }: Point): PixelBox => ({ left: x - DOT_HALF - 2, top: y - DOT_HALF - 2, width: DOT_HALF * 2 + 4, height: DOT_HALF * 2 + 4 })

const ROUNDS = 3
const WAYS = (['right', 'left'] as const).flatMap((opens) => (['down', 'up'] as const).map((grows) => ({ opens, grows })))

export function placeDots(boxes: readonly PixelBox[], sheet: SheetSize, inkUnder: InkUnder, pillWidths: readonly number[] = [], before: readonly MarkPlacement[] = [], view: SheetView | null = null): MarkPlacement[] {
  const whole = { left: 0, top: 0, ...sheet }
  const widths = boxes.map((_, index) => Math.max(pillWidths[index] ?? 0, PILL_HALF * 2))
  const freeAt = (spot: Point): PixelBox => (view && seen(view, spot) ? clearAt(view, spot.y) : whole)
  const placed: MarkPlacement[] = []
  const settle = (box: PixelBox, index: number): MarkPlacement => {
    const others = placed.flatMap((place, other) => (other === index ? [] : [{ place, dot: dotBox(place), pill: pillBox(place, widths[other], place.opens, roomFor(place, place.opens, freeAt(place)), place.grows) }]))
    const candidates = spots(box).flatMap((spot, rank) => {
      const covered = others.some(({ pill }) => meets(pill, dotBox(spot))) ? COVERS_DOT : 0
      const cost =
        inkUnder(spot, DOT_HALF) * HIDES_INK +
        rank * LESS_NATURAL +
        (!pillWidths[index] && AT_A_CORNER.has(rank) ? NAMELESS_AT_A_CORNER : 0) +
        covered +
        (others.every(({ place }) => apart(place, spot)) ? 0 : TAKEN) +
        (inside(spot, sheet) ? 0 : TAKEN * 2)
      const free = freeAt(spot)
      return WAYS.map(({ opens, grows }) => {
        const pill = pillBox(spot, widths[index], opens, roomFor(spot, opens, free), grows)
        const covers = others.some(({ dot }) => meets(pill, dot)) ? COVERS_DOT : 0
        const moves = before[index] && (before[index].spot !== rank || before[index].opens !== opens) ? MOVING : 0
        return { place: { ...spot, spot: rank, opens, grows }, cost: cost + covers + moves + (pillCost(pill, box, free, inkUnder) + linesCost(pill.lines)) * PILL_SHARE }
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

/** How wide a pill may be: short words are never broken, their pill moves instead. */
export const widthFor = (words: number, room: number): number => (words <= STAYS_ON_ONE_LINE ? Math.max(words, room) : room)

export function roomFor({ x, y }: Point, opens: PillSide, view: SheetView): number {
  const { left, width } = clearAt(view, y)
  return opens === 'right' ? left + width - (x - PILL_HALF) : x + PILL_HALF - left
}

const EDGE = PILL_HALF + 8
const EDGE_STEP = 24
const EDGE_STEPS = [0, ...Array.from({ length: 16 }, (_, index) => [index + 1, -index - 1]).flat()]
const EDGE_WAYS = [0, 1, 2, 3].flatMap((inward) => (['right', 'left'] as const).map((opens) => ({ inward, opens })))
const FARTHER_ALONG = 0.02

export interface EdgeChoice {
  step: number
  inward: number
  opens: PillSide
}

export interface EdgePlacement extends Point {
  towards: number
  grows: PillGrowth
}

const within = (value: number, from: number, to: number): number => Math.max(from, Math.min(value, to))

export function edgeAt(whole: SheetView, spot: Point, { step, inward, opens }: EdgeChoice): EdgePlacement {
  const [top, bottom] = [whole.top + EDGE, whole.top + whole.height - EDGE]
  const nearest = within(spot.y, top, bottom)
  const beside = nearest === spot.y
  const inwards = inward * EDGE_STEP
  const y = beside ? within(nearest + step * EDGE_STEP, top, bottom) : within(nearest + (nearest === top ? inwards : -inwards), top, bottom)
  const view = clearAt(whole, y)
  const [left, right] = [view.left + EDGE, view.left + view.width - EDGE]
  const along = within(spot.x, left, right)
  const x = within(along + (beside ? (along === left ? inwards : -inwards) : step * EDGE_STEP), left, right)
  return { x, y, towards: tipTowards({ x, y }, spot, opens), grows: y > whole.top + whole.height / 2 ? 'up' : 'down' }
}

export function edgeChoice(whole: SheetView, spot: Point, words: number, inkUnder: InkUnder, before: EdgeChoice | null = null): EdgeChoice {
  const candidates = EDGE_STEPS.flatMap((step) =>
    EDGE_WAYS.map(({ inward, opens }) => {
      const { x, y, grows } = edgeAt(whole, spot, { step, inward, opens })
      const view = clearAt(whole, y)
      const pill = pillBox({ x, y }, Math.max(words, PILL_HALF * 2), opens, roomFor({ x, y }, opens, view), grows)
      const inwards = opens === (x > view.left + view.width / 2 ? 'left' : 'right')
      const cost = pillCost(pill, NOWHERE, view, inkUnder) + linesCost(pill.lines) + (Math.abs(step) + inward * 3 + (inwards ? 0 : 1)) * FARTHER_ALONG +
        (before && (before.step !== step || before.inward !== inward || before.opens !== opens) ? MOVING : 0)
      return { choice: { step, inward, opens }, cost }
    })
  )
  return candidates.reduce((best, candidate) => (candidate.cost < best.cost ? candidate : best)).choice
}

const NOWHERE: PixelBox = { left: -1, top: -1, width: 0, height: 0 }

function tipTowards(from: Point, to: Point, opens: PillSide): number {
  const [across, down] = [to.x - from.x, to.y - from.y]
  const overWords = opens === 'right' ? across > 0 : across < 0
  if (overWords && down !== 0) return down > 0 ? 90 : -90
  return (Math.atan2(down, across) * 180) / Math.PI
}
