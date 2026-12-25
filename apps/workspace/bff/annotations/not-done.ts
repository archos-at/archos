import type { DocumentAnnotationRow } from '@/lib/db/schema/document-annotations'

/** The database refuses a dismissed mark that is still done (`document_annotations_done_while_open`). */
export const NOT_DONE = {
  doneBy: null,
  doneAt: null,
  doneHow: null,
  doneIn: null,
  sentAt: null,
} satisfies Partial<DocumentAnnotationRow>
