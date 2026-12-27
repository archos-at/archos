export interface PxBox {
  x: number
  y: number
  w: number
  h: number
}

type Share = { x: number; y: number; w: number; h: number }
type Point = { x: number; y: number }

export const PATCH_MIN_PX = 12
export const TOUCH_PX = 44
/** How far a fold's count stands out past its top right corner. */
export const FOLD_COUNT_PX = 8
const POINTER_REACH_PX = 20
const LABEL_H_PX = 18
const SHORT_W_PX = 18
const GAP_PX = 2
const POINTER_CLEARANCE_PX = 2
const UNFOLD_SPARE_PX = 8
const CHAR_PX = 6.6
const LABEL_PAD_PX = 10
const LABEL_MAX_W_PX = 256
const PIN_ABOVE_POINT_PX = 24
const FOLD_REACH_PX = { pointer: 48, touch: 88 }
const CELL_PX = 64
const SLOTS_HELD_BY_RIGHT_EDGE: ReadonlySet<number> = new Set([1, 3, 4])

export interface MarkToLay {
  id: string
  box: Share
  words: string
}

/** Where one label stands; more than one id is a fold, one „△“ for changes too close to label apart. */
export interface LabelSpot {
  ids: string[]
  box: PxBox
  wordy: boolean
}

export type Placement = { slot: number; wordy: boolean } | 'apart'

export interface LabelLayout {
  spots: LabelSpot[]
  patches: Map<string, PxBox>
  placements: Map<string, Placement>
}

type Laid = { id: string; words: string; patch: PxBox }
type Obstacle = { box: PxBox; owner: string | null }
type Standing = { spot: LabelSpot; obstacle: Obstacle; heldByRight: boolean }

const overlaps = (a: PxBox, b: PxBox): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

const middle = (box: PxBox): Point => ({ x: box.x + box.w / 2, y: box.y + box.h / 2 })

const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y)

const around = (box: PxBox, size: number): PxBox => {
  const w = Math.max(box.w, size)
  const h = Math.max(box.h, size)
  const { x, y } = middle(box)
  return { x: x - w / 2, y: y - h / 2, w, h }
}

const spanning = (a: PxBox, b: PxBox): PxBox => {
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }
}

const withCount = (box: PxBox): PxBox => ({ x: box.x, y: box.y - FOLD_COUNT_PX, w: box.w + FOLD_COUNT_PX, h: box.h + FOLD_COUNT_PX })

const core = (box: PxBox, size: number): PxBox => {
  const w = Math.min(box.w, size)
  const h = Math.min(box.h, size)
  const { x, y } = middle(box)
  return { x: x - w / 2, y: y - h / 2, w, h }
}

const patchPx = (box: Share, size: { width: number; height: number }): PxBox => ({
  x: box.x * size.width,
  y: box.y * size.height,
  w: Math.max(box.w * size.width, PATCH_MIN_PX),
  h: Math.max(box.h * size.height, PATCH_MIN_PX),
})

const wordsWidth = (words: string): number => Math.min(LABEL_MAX_W_PX, Math.ceil(LABEL_PAD_PX + (words.length + 2) * CHAR_PX))

const slotsBeside = (patch: PxBox, w: number): PxBox[] => {
  const h = LABEL_H_PX
  const above = patch.y - h - GAP_PX
  const below = patch.y + patch.h + GAP_PX
  const right = patch.x + patch.w - w
  return [
    { x: patch.x, y: above, w, h },
    { x: right, y: above, w, h },
    { x: patch.x, y: below, w, h },
    { x: right, y: below, w, h },
    { x: patch.x - w - GAP_PX, y: patch.y, w, h },
    { x: patch.x + patch.w + GAP_PX, y: patch.y, w, h },
  ]
}

export function obstacleField(): {
  add: (obstacle: Obstacle) => Obstacle
  meets: (box: PxBox, owners: readonly string[], except?: Obstacle) => boolean
} {
  const cells = new Map<string, Obstacle[]>()
  const keysOf = (box: PxBox): string[] => {
    const keys: string[] = []
    for (let column = Math.floor(box.x / CELL_PX); column <= Math.floor((box.x + box.w) / CELL_PX); column++) {
      for (let row = Math.floor(box.y / CELL_PX); row <= Math.floor((box.y + box.h) / CELL_PX); row++) keys.push(`${column}:${row}`)
    }
    return keys
  }
  return {
    add: (obstacle) => {
      for (const key of keysOf(obstacle.box)) {
        const cell = cells.get(key)
        if (!cell) cells.set(key, [obstacle])
        else if (!cell.includes(obstacle)) cell.push(obstacle)
      }
      return obstacle
    },
    meets: (box, owners, except) =>
      keysOf(box).some((key) =>
        (cells.get(key) ?? []).some(
          (obstacle) =>
            obstacle !== except && (obstacle.owner === null || !owners.includes(obstacle.owner)) && overlaps(obstacle.box, box)
        )
      ),
  }
}

/** Each label beside its patch, clear of other labels, pins and patch middles (a finger's room on touch); else „△“; else a fold, its count clear too; else none. */
export function layOutChangeLabels({
  marks,
  pins,
  size,
  wordy,
  touch,
  previous = null,
}: {
  marks: readonly MarkToLay[]
  pins: readonly Point[]
  size: { width: number; height: number }
  wordy: boolean
  touch: boolean
  previous?: LabelLayout | null
}): LabelLayout {
  const laid: Laid[] = marks.map((mark) => ({ id: mark.id, words: mark.words, patch: patchPx(mark.box, size) }))
  const patches = new Map(laid.map((one) => [one.id, one.patch]))
  const placements = new Map<string, Placement>()
  if (size.width <= 0) {
    return { patches, placements, spots: laid.map((one) => ({ ids: [one.id], box: slotsBeside(one.patch, SHORT_W_PX)[0], wordy: false })) }
  }
  const reach = touch ? TOUCH_PX : POINTER_REACH_PX
  const foldReach = touch ? FOLD_REACH_PX.touch : FOLD_REACH_PX.pointer
  const hit = (box: PxBox, spare = 0, fold = false): PxBox => {
    const drawn = fold ? withCount(box) : box
    const target = touch ? spanning(around(box, TOUCH_PX), drawn) : drawn
    const pad = (touch ? 0 : POINTER_CLEARANCE_PX) + spare
    return { x: target.x - pad, y: target.y - pad, w: target.w + 2 * pad, h: target.h + 2 * pad }
  }
  const field = obstacleField()
  for (const pin of pins) {
    const pinBox = { x: pin.x * size.width, y: pin.y * size.height - PIN_ABOVE_POINT_PX, w: PIN_ABOVE_POINT_PX, h: PIN_ABOVE_POINT_PX }
    field.add({ owner: null, box: hit(pinBox) })
  }
  for (const one of laid) field.add({ owner: one.id, box: core(one.patch, reach) })
  const bottom = size.height > 0 ? size.height : Number.POSITIVE_INFINITY
  const onPage = (box: PxBox): boolean => box.x >= 0 && box.y >= 0 && box.x + box.w <= size.width && box.y + box.h <= bottom
  const free = (id: string, box: PxBox, spare = 0): boolean => onPage(box) && !field.meets(hit(box, spare), [id])

  const standing: Standing[] = []
  const stand = (ids: string[], box: PxBox, isWordy: boolean, heldByRight: boolean): void => {
    standing.push({ spot: { ids, box, wordy: isWordy }, obstacle: field.add({ owner: null, box: hit(box) }), heldByRight })
  }
  const besidePatch = (one: Laid, was: Placement | undefined) => {
    const widths = wordy ? [wordsWidth(one.words), SHORT_W_PX] : [SHORT_W_PX]
    const tries = widths.flatMap((w) => slotsBeside(one.patch, w).map((box, slot) => ({ box, slot, wordy: w !== SHORT_W_PX })))
    const firstFree = (spare: number, among = tries) => among.find((tried) => free(one.id, tried.box, spare))
    if (was === undefined) return firstFree(0)
    if (was === 'apart') return firstFree(UNFOLD_SPARE_PX)
    const kept = tries.find((tried) => tried.slot === was.slot && tried.wordy === was.wordy)
    const wordsBack = wordy && !was.wordy ? firstFree(UNFOLD_SPARE_PX, tries.filter((tried) => tried.wordy)) : undefined
    return wordsBack ?? (kept && free(one.id, kept.box) ? kept : firstFree(0))
  }
  const freePlaceNear = (one: Laid): PxBox | undefined => {
    const from = middle(one.patch)
    const step = reach / 2
    const rings = Math.floor(foldReach / step)
    const tried: { box: PxBox; away: number }[] = []
    for (let dx = -rings; dx <= rings; dx++) {
      for (let dy = -rings; dy <= rings; dy++) {
        const away = Math.hypot(dx * step, dy * step)
        if (away === 0 || away > foldReach) continue
        tried.push({ box: { x: from.x + dx * step - SHORT_W_PX / 2, y: from.y + dy * step - LABEL_H_PX / 2, w: SHORT_W_PX, h: LABEL_H_PX }, away })
      }
    }
    return tried.sort((a, b) => a.away - b.away).find((spot) => free(one.id, spot.box))?.box
  }
  const foldHalfReach = hit({ x: 0, y: 0, w: SHORT_W_PX, h: LABEL_H_PX }).w / 2
  const folded = ({ spot, heldByRight }: Standing): PxBox => {
    const checked = hit(spot.box)
    const held = (heldByRight ? spot.box.x + spot.box.w - SHORT_W_PX : spot.box.x) + SHORT_W_PX / 2
    const middleX = Math.min(Math.max(held, checked.x + foldHalfReach), checked.x + checked.w - foldHalfReach)
    return { ...spot.box, x: middleX - SHORT_W_PX / 2, w: SHORT_W_PX }
  }
  const foldsFree = (into: Standing, box: PxBox, id: string): boolean =>
    onPage(withCount(box)) && !field.meets(hit(box, 0, true), [...into.spot.ids, id], into.obstacle)
  const join = (into: Standing, id: string, box: PxBox): void => {
    into.spot.ids.push(id)
    into.spot.box = box
    into.spot.wordy = false
    into.obstacle.box = hit(box, 0, true)
    field.add(into.obstacle)
  }

  const apart: Laid[] = []
  for (const one of laid) {
    const found = besidePatch(one, previous?.placements.get(one.id))
    placements.set(one.id, found ? { slot: found.slot, wordy: found.wordy } : 'apart')
    if (found) stand([one.id], found.box, found.wordy, SLOTS_HELD_BY_RIGHT_EDGE.has(found.slot))
    else apart.push(one)
  }
  for (const one of apart) {
    const from = middle(one.patch)
    let nearest: { entry: Standing; box: PxBox; away: number } | null = null
    for (const entry of standing) {
      const box = folded(entry)
      const away = distance(middle(box), from)
      if (away > foldReach || (nearest !== null && away >= nearest.away)) continue
      if (foldsFree(entry, box, one.id)) nearest = { entry, box, away }
    }
    if (nearest) {
      join(nearest.entry, one.id, nearest.box)
      continue
    }
    const room = freePlaceNear(one)
    if (room) stand([one.id], room, false, false)
  }
  return { spots: standing.map((entry) => entry.spot), patches, placements }
}
