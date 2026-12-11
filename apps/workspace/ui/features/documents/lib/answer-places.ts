import type { ChatMessage } from '@/features/chat/types'
import type { AnswerCard } from '@/shared/cards/schemas'

export type PlanBox = readonly [x: number, y: number, w: number, h: number]

export interface AnswerPlace {
  letter: string
  page: number
  box: PlanBox
  point: boolean
}

export interface AnswerRing {
  page: number
  box: PlanBox
  unsure: boolean
}

export interface AnswerOnPlan {
  messageId: string
  places: AnswerPlace[]
  rings: AnswerRing[]
}

type LookCard = Extract<AnswerCard, { type: 'look' }>

interface LookCount {
  page: number
  rings?: ReadonlyArray<{ region: readonly number[]; unsure?: boolean | null }> | null
}

const POINT_SIDE = 0.02

const isShare = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1

function boxOf(region: readonly number[] | null | undefined): PlanBox | null {
  if (!region || region.length !== 4 || !region.every(isShare)) return null
  const [x, y, w, h] = region
  return w > 0 && h > 0 ? [x, y, Math.min(w, 1 - x), Math.min(h, 1 - y)] : null
}

function pointBox(point: readonly number[] | null | undefined): PlanBox | null {
  if (!point || point.length !== 2 || !point.every(isShare)) return null
  const [x, y] = point
  return [Math.max(0, x - POINT_SIDE / 2), Math.max(0, y - POINT_SIDE / 2), POINT_SIDE, POINT_SIDE]
}

const lookCardsOn = (message: ChatMessage, documentId: string): LookCard[] =>
  (message.cards ?? []).filter(
    (card): card is LookCard => card?.type === 'look' && card.document.id === documentId
  )

const countsOf = (card: LookCard): readonly LookCount[] => (card as LookCard & { counts?: LookCount[] | null }).counts ?? []

export function answerOnPlan(message: ChatMessage, documentId: string): AnswerOnPlan | null {
  if (message.role !== 'assistant') return null
  const places: AnswerPlace[] = []
  const rings: AnswerRing[] = []
  for (const card of lookCardsOn(message, documentId)) {
    for (const item of card.items) {
      if (item.origin !== 'answer' || !item.letter || (item.frame ?? 'page') !== 'page') continue
      const region = boxOf(item.region)
      const box = region ?? pointBox(item.point)
      if (box && !places.some((place) => place.letter === item.letter)) {
        places.push({ letter: item.letter, page: item.page, box, point: region === null })
      }
    }
    for (const count of countsOf(card)) {
      for (const ring of count.rings ?? []) {
        const box = boxOf(ring.region)
        if (box) rings.push({ page: count.page, box, unsure: Boolean(ring.unsure) })
      }
    }
  }
  return places.length > 0 || rings.length > 0 ? { messageId: message.id, places, rings } : null
}

export function shownAnswer(
  messages: readonly ChatMessage[],
  documentId: string,
  picked: string | null
): AnswerOnPlan | null {
  const chosen = picked ? messages.find((message) => message.id === picked) : undefined
  const fromPick = chosen ? answerOnPlan(chosen, documentId) : null
  if (fromPick) return fromPick
  const newest = messages.findLast((message) => message.role === 'assistant')
  return newest ? answerOnPlan(newest, documentId) : null
}

export function answerDocumentOf(message: { cards?: readonly (AnswerCard | undefined)[] }): string | null {
  for (const card of message.cards ?? []) {
    if (card?.type !== 'look' || !card.document.id) continue
    if (card.items.some((item) => item.origin === 'answer')) return card.document.id
  }
  return null
}

export const firstSpot = (answer: AnswerOnPlan): { page: number; box: PlanBox } | null =>
  answer.places[0] ?? answer.rings[0] ?? null
