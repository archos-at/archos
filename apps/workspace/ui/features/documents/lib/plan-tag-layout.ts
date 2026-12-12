import type { PxBox } from './change-mark-layout'

export type Share = { x: number; y: number; w: number; h: number }
type Point = { x: number; y: number }

export const PIN_PX = 24
export const WIDE_PIN_PX = 30
export const LETTER_PX = 24
export const LETTER_TOUCH_PX = 44
const CLEAR_PX = 2
const DOT_PX = 6
const CELL_PX = 64
const LEADER_PX = [8, 20] as const
const AWAY_DEG = -45
const TURNS_DEG = [0, 30, -30, 60, -60, 90, -90, 120, -120, 150, -150, 180] as const

/** A pin's tip is its body's bottom left corner on the point; a letter's middle is on it. */
export interface TagToLay {
  id: string
  kind: 'pin' | 'letter'
  point: Point
  w: number
  h: number
}

/** How far the tag's own anchor moves off its point, in px; `end` is the body's middle when a leader runs to it. */
export interface TagSpot {
  slot: number
  dx: number
  dy: number
  end: Point | null
}

export type TagLayout = ReadonlyMap<string, TagSpot>

export const letterTag = (letter: string): string => `letter:${letter}`

const CLASSIC: TagSpot = { slot: 0, dx: 0, dy: 0, end: null }
const SLOTS = 1 + LEADER_PX.length * TURNS_DEG.length

const overlaps = (a: PxBox, b: PxBox): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

const padded = (box: PxBox, pad: number): PxBox => ({ x: box.x - pad, y: box.y - pad, w: box.w + 2 * pad, h: box.h + 2 * pad })

const bodyOf = (tag: TagToLay, at: Point, spot: Pick<TagSpot, 'dx' | 'dy'>): PxBox =>
  tag.kind === 'pin'
    ? { x: at.x + spot.dx, y: at.y + spot.dy - tag.h, w: tag.w, h: tag.h }
    : { x: at.x + spot.dx - tag.w / 2, y: at.y + spot.dy - tag.h / 2, w: tag.w, h: tag.h }

const spotAt = (tag: TagToLay, slot: number): TagSpot => {
  if (slot === 0) return CLASSIC
  const ring = Math.floor((slot - 1) / TURNS_DEG.length)
  const turn = TURNS_DEG[(slot - 1) % TURNS_DEG.length]
  const reach = Math.hypot(tag.w, tag.h) / 2 + LEADER_PX[ring]
  const angle = ((AWAY_DEG + turn) * Math.PI) / 180
  const end = { x: Math.round(Math.cos(angle) * reach), y: Math.round(Math.sin(angle) * reach) }
  return tag.kind === 'pin'
    ? { slot, dx: end.x - tag.w / 2, dy: end.y + tag.h / 2, end }
    : { slot, dx: end.x, dy: end.y, end }
}

function obstacleField(): {
  add: (box: PxBox, owner: string | null) => void
  meets: (box: PxBox, owner: string) => boolean
} {
  const cells = new Map<string, { box: PxBox; owner: string | null }[]>()
  const keysOf = (box: PxBox): string[] => {
    const keys: string[] = []
    for (let column = Math.floor(box.x / CELL_PX); column <= Math.floor((box.x + box.w) / CELL_PX); column++) {
      for (let row = Math.floor(box.y / CELL_PX); row <= Math.floor((box.y + box.h) / CELL_PX); row++) keys.push(`${column}:${row}`)
    }
    return keys
  }
  return {
    add: (box, owner) => {
      const obstacle = { box, owner }
      for (const key of keysOf(box)) {
        const cell = cells.get(key)
        if (cell) cell.push(obstacle)
        else cells.set(key, [obstacle])
      }
    },
    meets: (box, owner) =>
      keysOf(box).some((key) => (cells.get(key) ?? []).some((obstacle) => obstacle.owner !== owner && overlaps(obstacle.box, box))),
  }
}

/** Letters first, clear of text, change labels and each other; then pins, clear of all that and every letter and point. Each keeps its classic spot where free, else the nearest free spot on the page a short leader away (a free earlier one first), else the classic spot. */
export function layOutPlanTags({
  tags,
  text,
  labels,
  size,
  previous = null,
}: {
  tags: readonly TagToLay[]
  text: readonly Share[]
  labels: readonly Share[]
  size: { width: number; height: number }
  previous?: TagLayout | null
}): TagLayout {
  const spots = new Map<string, TagSpot>()
  if (size.width <= 0) {
    for (const tag of tags) spots.set(tag.id, CLASSIC)
    return spots
  }
  const bottom = size.height > 0 ? size.height : Number.POSITIVE_INFINITY
  const px = (share: Share): PxBox => ({ x: share.x * size.width, y: share.y * size.height, w: share.w * size.width, h: share.h * size.height })
  const pointOf = (tag: TagToLay): Point => ({ x: tag.point.x * size.width, y: tag.point.y * size.height })
  const onPage = (box: PxBox): boolean => box.x >= 0 && box.y >= 0 && box.x + box.w <= size.width && box.y + box.h <= bottom
  const field = obstacleField()
  for (const share of [...text, ...labels]) {
    if (share.w > 0 && share.h > 0) field.add(padded(px(share), CLEAR_PX), null)
  }
  const lay = (kind: TagToLay['kind']): void => {
    const these = tags.filter((tag) => tag.kind === kind)
    for (const tag of these) {
      const at = pointOf(tag)
      field.add({ x: at.x - DOT_PX / 2, y: at.y - DOT_PX / 2, w: DOT_PX, h: DOT_PX }, tag.id)
    }
    for (const tag of these) {
      const at = pointOf(tag)
      const free = (spot: TagSpot): boolean => {
        const body = bodyOf(tag, at, spot)
        return (spot.slot === 0 || onPage(body)) && !field.meets(padded(body, CLEAR_PX), tag.id)
      }
      const was = previous?.get(tag.id)?.slot ?? 0
      const order = [0, ...(was > 0 && was < SLOTS ? [was] : []), ...Array.from({ length: SLOTS - 1 }, (_, index) => index + 1)]
      const chosen = order.map((slot) => spotAt(tag, slot)).find(free) ?? CLASSIC
      spots.set(tag.id, chosen)
      field.add(bodyOf(tag, at, chosen), null)
    }
  }
  lay('letter')
  lay('pin')
  return spots
}
