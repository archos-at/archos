import { placeWords } from '@/lib/text/place-words'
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
  page: number
  box: PlanBox
  unsure: boolean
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
    for (const count of entries(card.counts)) {
      if (typeof count.page !== 'number' || !readsOn(count.revision_id, answeredAt, revision)) continue
      for (const ring of entries(count.rings)) {
        const box = boxOf(ring.region)
        if (box) rings.push({ page: count.page, box, unsure: ring.unsure === true })
      }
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
  content?: string
  cards?: readonly unknown[]
}

export interface AnswerOnPlan {
  messageId: string
  places: LetteredPlace[]
  rings: AnswerRing[]
  /** What the answer says about each lettered place. */
  words: ReadonlyMap<string, string>
}

export function answerOnPlan(message: AnswerMessage, documentId: string, revision: PlanRevision | null = null): AnswerOnPlan | null {
  if (message.role !== 'assistant') return null
  const { lettered, rings } = answerPlacesOf(message.cards, { documentId, answeredAt: new Date(message.timestamp), revision })
  if (lettered.length === 0 && rings.length === 0) return null
  return { messageId: message.id, places: lettered, rings, words: placeWords(message.content ?? '') }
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
