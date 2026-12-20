import type { PagePoint } from '@/lib/annotations/measure-shapes'
import { DOORS, UNSURE_DOOR, doorBox } from '../annotations/doors'
import { SHEET_HEIGHT, SHEET_WIDTH } from '../annotations/fixtures'

type Box = [number, number, number, number]

const boxOf = ([a, b]: PagePoint[]): Box => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])]
const centre = ([x, y, w, h]: Box): PagePoint => [x + w / 2, y + h / 2]
const holds = ([x, y, w, h]: Box, [px, py]: PagePoint, slack = 0) =>
  px >= x - slack && px <= x + w + slack && py >= y - slack && py <= y + h + slack

const WINDOWS: Box[] = [
  [90, 500],
  [230, 500],
  [90, 80],
  [230, 80],
].map(([x, y]): Box => [+(x / SHEET_WIDTH).toFixed(5), +(1 - (y + 3) / SHEET_HEIGHT).toFixed(5), +(60 / SHEET_WIDTH).toFixed(5), +(6 / SHEET_HEIGHT).toFixed(5)])

const KIND_WORDS = { door: 'Tür', window: 'Fenster' } as const
const KINDS = [
  { kind: KIND_WORDS.door, found: DOORS.length },
  { kind: KIND_WORDS.window, found: WINDOWS.length },
]

const answer = (fields: { kind: 'door' | 'window' | 'other'; example: Box | null; sure: Box[]; unsure: Box[]; within: Box | null; lookedFor: string | null }) => ({
  total: fields.sure.length,
  withExample: fields.sure.length + (fields.example ? 1 : 0),
  example: fields.example,
  boxes: fields.sure,
  unsure: fields.unsure,
  symbol: fields.kind === 'other' ? null : { kind: KIND_WORDS[fields.kind], sure: 0.9, meaning: null },
  lookedFor: fields.lookedFor,
  within: fields.within,
  suggestions: KINDS.filter((each) => fields.kind === 'other' || each.kind !== KIND_WORDS[fields.kind]),
  kinds: KINDS,
  read: true,
  ...(asked('notes') ? { notLookedAt: 2, leftOut: 7, unread: [[0.5, 0, 0.5, 1]] } : {}),
})

function asked(flag: string): number | null {
  return typeof window === 'undefined' ? null : Number(new URL(window.location.href).searchParams.get(flag)) || null
}

const unsureDoors = (): number[] => {
  const unsure = asked('unsure')
  if (!unsure || unsure < 1) return [UNSURE_DOOR]
  return DOORS.map((_, index) => index).slice(-Math.min(unsure, DOORS.length - 1))
}

export function counted(points: PagePoint[], what: string | null) {
  const small = points.length === 2 && boxOf(points)[2] < 0.06 && boxOf(points)[3] < 0.08
  const within = points.length >= 2 && !small ? boxOf(points) : null
  const pointedAt = small ? centre(boxOf(points)) : (points[2] ?? null)
  const inside = (box: Box) => !within || holds(within, centre(box))
  const kind = what ? (/window|fenster/i.test(what) ? 'window' : /door|tür/i.test(what) ? 'door' : 'other') : null
  if (kind === 'window' || (!kind && pointedAt && WINDOWS.some((box) => holds(box, pointedAt, 0.01)))) {
    const own = kind ? -1 : WINDOWS.findIndex((box) => pointedAt && holds(box, pointedAt, 0.01))
    return answer({ kind: 'window', example: own >= 0 ? WINDOWS[own] : null, sure: WINDOWS.filter((box, index) => index !== own && inside(box)), unsure: [], within, lookedFor: what })
  }
  const doors = DOORS.map(doorBox)
  const own = kind ? -1 : doors.findIndex((box) => pointedAt && holds(box, pointedAt, 0.01))
  if (kind === 'door' || own >= 0) {
    const unsureAt = unsureDoors()
    const sure = doors.filter((box, index) => index !== own && !unsureAt.includes(index) && inside(box))
    const unsure = unsureAt.filter((index) => index !== own && inside(doors[index])).map((index) => doors[index])
    return answer({ kind: 'door', example: own >= 0 ? doors[own] : null, sure, unsure, within, lookedFor: what })
  }
  return answer({ kind: 'other', example: small ? boxOf(points) : null, sure: [], unsure: [], within, lookedFor: what })
}
