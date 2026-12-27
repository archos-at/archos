import type { AnswerCard } from './schemas'

type LookItem = Extract<AnswerCard, { type: 'look' }>['items'][number]

export const lookItemShown = (origin: LookItem['origin']): boolean => origin === 'reference' || origin === 'answer'

export const looksAtNothing = (card: AnswerCard | undefined): boolean => card?.type === 'look' && card.items.length === 0 && !card.counts?.some(({ rings }) => rings.length > 0)

export const EVIDENCE_INK = 'var(--evidence-ink)'

const PLACE_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'

type ShownItem = { origin?: unknown; frame?: unknown; letter?: unknown }

/** An answer that wrote no place of its own keeps the spots it showed while it answered, lettered in order. */
export function shownSpotLetters(items: readonly ShownItem[]): (string | null)[] {
  if (items.some((item) => item.origin === 'answer' && typeof item.letter === 'string')) return items.map(() => null)
  let next = 0
  return items.map((item) =>
    item.origin === 'reference' && (item.frame ?? 'page') === 'page' ? (PLACE_LETTERS[next++] ?? null) : null
  )
}
