import type { AnswerCard } from './schemas'

type LookItem = Extract<AnswerCard, { type: 'look' }>['items'][number]

export const lookItemShown = (origin: LookItem['origin']): boolean => origin === 'reference' || origin === 'answer'

export const looksAtNothing = (card: AnswerCard | undefined): boolean => card?.type === 'look' && card.items.length === 0

export const lookItemColor = (shelf: 'stored' | 'base' | undefined, origin: LookItem['origin']): string =>
  lookItemShown(origin) ? 'var(--paper-ink)' : `var(--source-${shelf === 'base' ? 'law' : 'project'})`
