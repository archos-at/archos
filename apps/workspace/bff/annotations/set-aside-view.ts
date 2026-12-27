import type { SetAsideRow } from './set-aside-repository'
import type { NotRaisedView } from './set-aside-wire'

export function notRaisedView(
  row: Pick<SetAsideRow, 'id' | 'documentId' | 'number' | 'page' | 'body' | 'setAsideReason' | 'setAsideNote' | 'closedBy' | 'closedAt'>,
  setAsideByName: string | null
): NotRaisedView {
  return {
    annotationId: row.id,
    documentId: row.documentId,
    number: row.number,
    page: row.page,
    body: row.body,
    reason: row.setAsideReason ?? 'intended',
    note: row.setAsideNote,
    setAsideBy: row.closedBy,
    setAsideByName,
    setAsideAt: row.closedAt ? row.closedAt.toISOString() : null,
  }
}
