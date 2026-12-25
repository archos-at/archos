import { shownSpotLetters } from './look'

export type PlanBox = readonly [x: number, y: number, w: number, h: number]

export interface PlanRevision {
  versionId: string
  from: Date
  until: Date | null
}

export interface AnswerPlace {
  documentId: string
  letter: string | null
  page: number
  box: PlanBox
  point: readonly [x: number, y: number] | null
}

export type LetteredPlace = AnswerPlace & { letter: string }

export interface AnswerRing {
  key: string
  count: string
  page: number
  box: PlanBox
  unsure: boolean
  what: string | null
  position: number
  of: number
}

export interface AnswerPlaces {
  lettered: LetteredPlace[]
  framed: AnswerPlace[]
  rings: AnswerRing[]
}

export interface AnswerScope {
  documentId: string
  answeredAt: Date
  revision: PlanRevision | null
}

const POINT_SIDE = 0.02
export const WHOLE_PAGE: PlanBox = [0, 0, 1, 1]

type Entry = Record<string, unknown>

const isEntry = (value: unknown): value is Entry => typeof value === 'object' && value !== null && !Array.isArray(value)

const isShare = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1

const entries = (value: unknown): Entry[] => (Array.isArray(value) ? value.filter(isEntry) : [])

function boxOf(region: unknown): PlanBox | null {
  if (!Array.isArray(region) || region.length !== 4 || !region.every(isShare)) return null
  const [x, y, w, h] = region as number[]
  return w > 0 && h > 0 ? [x, y, Math.min(w, 1 - x), Math.min(h, 1 - y)] : null
}

function pointOf(point: unknown): readonly [number, number] | null {
  if (!Array.isArray(point) || point.length !== 2 || !point.every(isShare)) return null
  return [point[0] as number, point[1] as number]
}

const pointBox = ([x, y]: readonly [number, number]): PlanBox => [
  Math.max(0, x - POINT_SIDE / 2),
  Math.max(0, y - POINT_SIDE / 2),
  POINT_SIDE,
  POINT_SIDE,
]

const letterOf = (item: Entry): string | null =>
  typeof item.letter === 'string' && /^[A-Z]$/.test(item.letter) ? item.letter : null

export function readsOn(revisionId: unknown, answeredAt: Date, revision: PlanRevision | null): boolean {
  if (!revision) return true
  if (typeof revisionId === 'string' && revisionId) return revisionId === revision.versionId
  return answeredAt >= revision.from && (revision.until === null || answeredAt < revision.until)
}

const atLeast = (value: unknown, least: number): number => (typeof value === 'number' && Number.isFinite(value) ? Math.max(value, least) : least)

function ringsOf(count: Entry, key: string): AnswerRing[] {
  const { page } = count
  if (typeof page !== 'number') return []
  const what = typeof count.what === 'string' && count.what ? count.what : null
  const drawn = entries(count.rings).flatMap((ring) => {
    const box = boxOf(ring.region)
    return box ? [{ box, unsure: ring.unsure === true }] : []
  })
  const unsureDrawn = drawn.filter((ring) => ring.unsure).length
  const of = { sure: atLeast(count.total, drawn.length - unsureDrawn), unsure: unsureDrawn }
  const seen = { sure: 0, unsure: 0 }
  return drawn.map(({ box, unsure }, index) => {
    const kind = unsure ? 'unsure' : 'sure'
    seen[kind] += 1
    return { key: `${key}:${index}`, count: key, page, box, unsure, what, position: seen[kind], of: of[kind] }
  })
}

const countKey = (documentId: string, index: number): string => `count:${documentId}:${index}`

const looksOn = (cards: unknown, documentId: string): Entry[] =>
  entries(cards).filter((card) => card.type === 'look' && isEntry(card.document) && card.document.id === documentId)

function placeOf(item: Entry, documentId: string, shown: string | null = null): AnswerPlace | null {
  const named = item.origin === 'answer'
  if (!(named || shown) || (item.frame ?? 'page') !== 'page' || typeof item.page !== 'number') return null
  const region = boxOf(item.region)
  const point = region ? null : pointOf(item.point)
  const box = region ?? (point && pointBox(point))
  return box ? { documentId, letter: named ? letterOf(item) : shown, page: item.page, box, point } : null
}

export function answerPlacesOf(cards: unknown, { documentId, answeredAt, revision }: AnswerScope): AnswerPlaces {
  const lettered: LetteredPlace[] = []
  const framed: AnswerPlace[] = []
  const rings: AnswerRing[] = []
  for (const card of looksOn(cards, documentId)) {
    const items = entries(card.items)
    const shown = shownSpotLetters(items)
    for (const [index, item] of items.entries()) {
      if (!readsOn(item.revision_id, answeredAt, revision)) continue
      const place = placeOf(item, documentId, shown[index])
      if (!place) continue
      const { letter } = place
      if (letter === null) framed.push(place)
      else if (!lettered.some((known) => known.letter === letter)) lettered.push({ ...place, letter })
    }
    for (const [index, count] of entries(card.counts).entries()) {
      if (readsOn(count.revision_id, answeredAt, revision)) rings.push(...ringsOf(count, countKey(documentId, index)))
    }
  }
  return { lettered, framed, rings }
}

export function firstAnswerPlace(cards: unknown, scope: AnswerScope): AnswerPlace | null {
  const { lettered, framed } = answerPlacesOf(cards, scope)
  const byLetter = [...lettered].sort((a, b) => a.letter.localeCompare(b.letter))
  return byLetter[0] ?? framed[0] ?? null
}

export type AnswerLetter = LetteredPlace & { documentName: string; revisionId: string | null }

const revisionOf = (item: Entry): string | null =>
  typeof item.revision_id === 'string' && item.revision_id ? item.revision_id : null

export function answerLetters(cards: unknown): ReadonlyMap<string, AnswerLetter> {
  const letters = new Map<string, AnswerLetter>()
  for (const card of entries(cards)) {
    if (card.type !== 'look' || !isEntry(card.document) || typeof card.document.id !== 'string') continue
    const documentName = typeof card.document.name === 'string' ? card.document.name : ''
    for (const item of entries(card.items)) {
      const place = placeOf(item, card.document.id)
      if (!place?.letter || letters.has(place.letter)) continue
      letters.set(place.letter, { ...place, letter: place.letter, documentName, revisionId: revisionOf(item) })
    }
  }
  return letters
}

export interface AnswerCount {
  what: string | null
  total: number
  every: AnswerLetter
  toCheck: AnswerLetter[]
}

const around = (boxes: readonly PlanBox[]): PlanBox => {
  const left = Math.min(...boxes.map(([x]) => x))
  const top = Math.min(...boxes.map(([, y]) => y))
  return [left, top, Math.max(...boxes.map(([x, , w]) => x + w)) - left, Math.max(...boxes.map(([, y, , h]) => y + h)) - top]
}

export function answerCounts(cards: unknown): AnswerCount[] {
  return entries(cards).flatMap((card) => {
    const { document } = card
    if (card.type !== 'look' || !isEntry(document) || typeof document.id !== 'string') return []
    const documentId = document.id
    const documentName = typeof document.name === 'string' ? document.name : ''
    return entries(card.counts).flatMap((count, index) => {
      const key = countKey(documentId, index)
      const rings = ringsOf(count, key)
      if (rings.length === 0) return []
      const at = (letter: string, page: number, box: PlanBox): AnswerLetter => ({ documentId, documentName, letter, page, box, point: null, revisionId: revisionOf(count) })
      const toCheck = rings.filter((ring) => ring.unsure)
      return [
        {
          what: rings[0].what,
          total: atLeast(count.total, rings.length - toCheck.length),
          every: at(key, rings[0].page, around(rings.map((ring) => ring.box))),
          toCheck: toCheck.map((ring) => at(ring.key, ring.page, ring.box)),
        },
      ]
    })
  })
}

export function pointedAt(answer: AnswerOnPlan, key: string): { page: number; box: PlanBox } | null {
  const counted = answer.rings.find((ring) => ring.count === key)
  if (counted) return { page: counted.page, box: WHOLE_PAGE }
  const { page, box } = answer.places.find(({ letter }) => letter === key) ?? answer.rings.find((ring) => ring.key === key) ?? {}
  return page && box ? { page, box } : null
}

export const nextToCheck = (answer: AnswerOnPlan, key: string): string | null => {
  const at = answer.rings.find((ring) => ring.key === key)
  if (!at?.unsure) return null
  return answer.rings.find((ring) => ring.unsure && ring.count === at.count && ring.position === at.position + 1)?.key ?? null
}

export function answerDocumentOf(cards: unknown): string | null {
  for (const card of entries(cards)) {
    if (card.type !== 'look' || !isEntry(card.document) || typeof card.document.id !== 'string') continue
    const placed = entries(card.items).some((item) => item.origin === 'answer' || item.origin === 'reference')
    if (placed) return card.document.id
  }
  return null
}

export interface AnswerMessage {
  id: string
  role: string
  timestamp: Date
  cards?: readonly unknown[]
}

export interface AnswerOnPlan {
  messageId: string
  places: LetteredPlace[]
  rings: AnswerRing[]
}

export function answerOnPlan(message: AnswerMessage, documentId: string, revision: PlanRevision | null = null): AnswerOnPlan | null {
  if (message.role !== 'assistant') return null
  const { lettered, rings } = answerPlacesOf(message.cards, { documentId, answeredAt: new Date(message.timestamp), revision })
  return lettered.length > 0 || rings.length > 0 ? { messageId: message.id, places: lettered, rings } : null
}

export function shownAnswer(
  messages: readonly AnswerMessage[],
  documentId: string,
  picked: string | null,
  revision: PlanRevision | null = null
): AnswerOnPlan | null {
  const chosen = picked ? messages.find((message) => message.id === picked) : undefined
  const fromPick = chosen ? answerOnPlan(chosen, documentId, revision) : null
  if (fromPick) return fromPick
  const newest = messages.findLast((message) => message.role === 'assistant')
  return newest ? answerOnPlan(newest, documentId, revision) : null
}

export const firstSpot = (answer: AnswerOnPlan): { page: number; box: PlanBox } | null =>
  answer.places[0] ?? answer.rings[0] ?? null
