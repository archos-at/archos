import { selectionWithin } from '@/components/ui/selection-within'
import type { AnswerExcerpt } from '../composer-types'
import { clipExcerpt, EXCERPT_SOURCE_ATTRIBUTE } from './answer-excerpt'

export interface SelectedExcerpt extends AnswerExcerpt {
  rect: DOMRect
}

export const selectedExcerpt = (selection: Selection | null): SelectedExcerpt | null => {
  const within = selectionWithin(selection, EXCERPT_SOURCE_ATTRIBUTE)
  const text = within ? clipExcerpt(within.text) : ''
  return within && text ? { messageId: within.source, text, rect: within.rect } : null
}
