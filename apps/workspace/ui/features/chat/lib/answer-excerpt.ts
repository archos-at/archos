import { selectionWithin } from '@/components/ui/selection-pill'
import type { AnswerExcerpt, ComposerExcerpt } from '../composer-types'

export const MAX_ANSWER_EXCERPT_CHARS = 2000

export const EXCERPT_SOURCE_ATTRIBUTE = 'data-answer-excerpt-source'

export interface SelectedExcerpt extends AnswerExcerpt {
  rect: DOMRect
}

export const clipExcerpt = (text: string): string => {
  const trimmed = text.trim()
  if (trimmed.length <= MAX_ANSWER_EXCERPT_CHARS) return trimmed
  return Array.from(trimmed).slice(0, MAX_ANSWER_EXCERPT_CHARS).join('').trimEnd()
}

export const selectedExcerpt = (selection: Selection | null): SelectedExcerpt | null => {
  const within = selectionWithin(selection, EXCERPT_SOURCE_ATTRIBUTE)
  const text = within ? clipExcerpt(within.text) : ''
  return within && text ? { messageId: within.source, text, rect: within.rect } : null
}

export const excerptFor = (
  excerpt: ComposerExcerpt | null,
  conversationId: string | null | undefined
): ComposerExcerpt | null => (excerpt && conversationId && excerpt.conversationId === conversationId ? excerpt : null)

export const readStoredExcerpt = (value: unknown): AnswerExcerpt | null => {
  if (!value || typeof value !== 'object') return null
  const { messageId, text } = value as { messageId?: unknown; text?: unknown }
  if (typeof messageId !== 'string' || typeof text !== 'string') return null
  const clipped = clipExcerpt(text)
  return clipped ? { messageId, text: clipped } : null
}
