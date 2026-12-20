import type { DocumentAnnotationRow } from '@/lib/db/schema/document-annotations'
import type { AnnotationView } from './types'

type RoundFactsRow = Pick<
  DocumentAnnotationRow,
  'title' | 'sharedWith' | 'doneBy' | 'doneAt' | 'doneHow' | 'doneIn' | 'sentAt' | 'change' | 'foundIn' | 'foundAt' | 'carryPlace' | 'carryBefore' | 'carryDeclinedTo' | 'carryUndone'
>
type RoundFactsView = Pick<
  AnnotationView,
  'title' | 'sharedWith' | 'doneBy' | 'doneByName' | 'doneAt' | 'doneHow' | 'doneIn' | 'sentAt' | 'change' | 'notedBy'
>

/** An item's review facts (ADR-0210) before anyone acted on them: no title, office only, not done, not a change. */
export const noRoundFacts = (): RoundFactsRow => ({
  title: null,
  sharedWith: [],
  doneBy: null,
  doneAt: null,
  doneHow: null,
  doneIn: null,
  sentAt: null,
  change: null,
  foundIn: null,
  foundAt: null,
  carryPlace: null,
  carryBefore: null,
  carryDeclinedTo: null,
  carryUndone: false,
})

export const noRoundFactsView = (): RoundFactsView => ({
  title: null,
  sharedWith: [],
  doneBy: null,
  doneByName: null,
  doneAt: null,
  doneHow: null,
  doneIn: null,
  sentAt: null,
  change: null,
  notedBy: [],
})
