import 'server-only'
import { UnprocessableError } from '@/lib/api/errors'
import type { Document } from '@/lib/db/schema/documents'
import { surfaceOf } from '@/lib/documents/file-surface'
import { isPage, type PageFacts } from '@/lib/pages/page-document'
import { passageColumns, type Passage } from './passage-wire'

export function placeMarkPassages(doc: Pick<Document, 'filename' | 'contentType'>, passages: readonly (Passage | undefined)[]) {
  const onText = surfaceOf(doc).kind === 'text'
  const quoted = passages.filter((passage) => passage !== undefined).length
  if (!onText && quoted > 0) {
    throw new UnprocessableError('Only a text file (Markdown, CSV, plain text) takes an annotation on a passage.', {
      field: 'passage',
      reason: 'not-a-text',
    })
  }
  if (onText && quoted < passages.length) {
    throw new UnprocessableError('A mark on a text file is set on a passage of it: give `passage` with the words it is about.', {
      field: 'passage',
      reason: 'text-needs-passage',
    })
  }
  return passages.map((passage) => (passage ? { anchor: 'passage' as const, ...passageColumns(passage) } : {}))
}

export const goesWithThePage = (doc: PageFacts, anchored: { anchor?: string } | undefined): boolean => anchored?.anchor === 'passage' && isPage(doc)
