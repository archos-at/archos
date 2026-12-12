import type { FindingState } from './finding'

/** The match key of "the same finding" (docs/architecture/document-annotations.md#set-aside-not-raised-again). */
export interface FindingKey {
  finding: FindingState
  subject: string | null
  page: number
  x: number
  y: number
  w: number | null
  h: number | null
}

/** A share of the page's width or height: 2 % of an A1 sheet is about 17 mm. */
export const PLACE_TOLERANCE = 0.02

export const OVERLAP_OF_SMALLER_REGION = 0.5

export function subjectKey(subject: string | null | undefined): string | null {
  const words = (subject ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .split(/[\s.\-/_,;:]+/)
    .filter(Boolean)
    .map((word) => (/^\d+$/.test(word) ? word.replace(/^0+(?=\d)/, '') : word))
  return words.length > 0 ? words.join(' ') : null
}

interface Box {
  x0: number
  y0: number
  x1: number
  y1: number
}

const boxOf = (key: Pick<FindingKey, 'x' | 'y' | 'w' | 'h'>): Box => ({
  x0: key.x,
  y0: key.y,
  x1: key.x + (key.w ?? 0),
  y1: key.y + (key.h ?? 0),
})

const isRegion = (key: Pick<FindingKey, 'w' | 'h'>): boolean => (key.w ?? 0) > 0 && (key.h ?? 0) > 0

const grown = (box: Box, by: number): Box => ({ x0: box.x0 - by, y0: box.y0 - by, x1: box.x1 + by, y1: box.y1 + by })

const area = (box: Box): number => Math.max(box.x1 - box.x0, 0) * Math.max(box.y1 - box.y0, 0)

const overlap = (a: Box, b: Box): number =>
  area({ x0: Math.max(a.x0, b.x0), y0: Math.max(a.y0, b.y0), x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1) })

const centre = (box: Box): [number, number] => [(box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2]

export function samePlace(a: Omit<FindingKey, 'finding' | 'subject'>, b: Omit<FindingKey, 'finding' | 'subject'>): boolean {
  if (a.page !== b.page) return false
  const [boxA, boxB] = [boxOf(a), boxOf(b)]
  const [ax, ay] = centre(boxA)
  const [bx, by] = centre(boxB)
  if (Math.hypot(ax - bx, ay - by) <= PLACE_TOLERANCE) return true
  if (isRegion(a) && isRegion(b)) return overlap(boxA, boxB) >= OVERLAP_OF_SMALLER_REGION * Math.min(area(boxA), area(boxB))
  const region = isRegion(a) ? boxA : isRegion(b) ? boxB : null
  if (!region) return false
  const [px, py] = isRegion(a) ? [bx, by] : [ax, ay]
  const near = grown(region, PLACE_TOLERANCE)
  return px >= near.x0 && px <= near.x1 && py >= near.y0 && py <= near.y1
}

export function sameFinding(raised: FindingKey, setAside: FindingKey): boolean {
  return (
    raised.finding === setAside.finding &&
    subjectKey(raised.subject) === subjectKey(setAside.subject) &&
    samePlace(raised, setAside)
  )
}
