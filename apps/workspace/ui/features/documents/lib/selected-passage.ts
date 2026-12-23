import { selectionWithin } from '@/components/ui/selection-within'
import { MAX_PASSAGE_CHARS, quoteOf, type Passage } from '@/lib/annotations/passage-wire'
import { spanOf, textNodesOf } from './passage-anchor'

export { MAX_PASSAGE_CHARS }
export const PASSAGE_SOURCE_ATTRIBUTE = 'data-passage-source'

export interface SelectedPassage {
  documentId: string
  text: string
  rect: DOMRect
  /** The selection as an Anmerkung quotes it: its words, trimmed and at most 2000 characters, with what stands around them. */
  quote: Passage | null
}

const clipped = (text: string): string => Array.from(text.trim()).slice(0, MAX_PASSAGE_CHARS).join('').trimEnd()

function quoteWithin(element: Element, range: Range): Passage | null {
  const span = spanOf(element, range)
  if (!span) return null
  const { text } = textNodesOf(element)
  const picked = text.slice(span.start, span.end)
  const start = span.start + picked.length - picked.trimStart().length
  const end = Math.min(span.start + picked.trimEnd().length, start + MAX_PASSAGE_CHARS)
  return end > start ? quoteOf(text, { start, end }) : null
}

export const selectedPassage = (selection: Selection | null): SelectedPassage | null => {
  const within = selectionWithin(selection, PASSAGE_SOURCE_ATTRIBUTE)
  const text = within ? clipped(within.text) : ''
  if (!within || !text) return null
  return { documentId: within.source, text, rect: within.rect, quote: quoteWithin(within.element, within.range) }
}
