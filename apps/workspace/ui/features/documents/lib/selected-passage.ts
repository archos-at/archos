import { selectionWithin } from '@/components/ui/selection-pill'

export const PASSAGE_SOURCE_ATTRIBUTE = 'data-passage-source'
export const MAX_PASSAGE_CHARS = 2000

export interface SelectedPassage {
  documentId: string
  text: string
  rect: DOMRect
}

const clipped = (text: string): string => Array.from(text.trim()).slice(0, MAX_PASSAGE_CHARS).join('').trimEnd()

export const selectedPassage = (selection: Selection | null): SelectedPassage | null => {
  const within = selectionWithin(selection, PASSAGE_SOURCE_ATTRIBUTE)
  const text = within ? clipped(within.text) : ''
  return within && text ? { documentId: within.source, text, rect: within.rect } : null
}
