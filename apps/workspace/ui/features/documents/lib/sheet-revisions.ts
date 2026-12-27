import type { AnnotationStatus, AnnotationView } from '@/lib/annotations/types'
import type { SheetRevision, SheetRevisionView } from '@/lib/documents/sheet-revisions-wire'
import { localCalendarDay } from '@/lib/format'

/** What the view honours while a revision is shown: an older one is read-only, and measuring still works. */
export interface RevisionMode {
  readOnly: boolean
  canMeasure: true
}

export const CURRENT_MODE: RevisionMode = { readOnly: false, canMeasure: true }
export const OLDER_MODE: RevisionMode = { readOnly: true, canMeasure: true }

const dayOf = (iso: string) => localCalendarDay(new Date(iso))

export function issuedDay(revision: Pick<SheetRevision, 'titleBlock' | 'uploadedAt'>): { printed: boolean; day: string } {
  return revision.titleBlock.issuedOn ? { printed: true, day: revision.titleBlock.issuedOn } : { printed: false, day: dayOf(revision.uploadedAt) }
}

export type ReviewLine = { kind: 'until'; day: string } | { kind: 'open' } | { kind: 'closed'; day: string } | { kind: 'none' }

export function reviewLine(review: SheetRevision['review']): ReviewLine {
  if (!review) return { kind: 'none' }
  if (review.closedAt) return { kind: 'closed', day: dayOf(review.closedAt) }
  return review.dueOn ? { kind: 'until', day: review.dueOn } : { kind: 'open' }
}

export function broughtLine(revision: Pick<SheetRevision, 'note' | 'brought'>, oldest: boolean) {
  const { changes, correctionsDone } = revision.brought
  return { note: revision.note, changes, correctionsDone, firstIssue: oldest && !revision.note && changes === 0 && correctionsDone === 0 }
}

const later = (at: string | null | undefined, cutoff: number | null) => cutoff !== null && !!at && Date.parse(at) > cutoff

function statusThen(annotation: AnnotationView, item: SheetRevisionView['items'][number]): AnnotationStatus {
  if (item.state === 'closed') return item.closedHow ?? annotation.status
  if (annotation.status === 'proposed') return 'proposed'
  const undecidedFind = annotation.authorKind !== 'person' && annotation.kind !== 'change' && !annotation.acceptedBy
  return undecidedFind ? 'proposed' : 'open'
}

/** The sheet's annotation views cut at `asOf`: state, done marks, replies and notes as they stood, nothing to act on. */
export function asTheyStood(annotations: readonly AnnotationView[], view: Pick<SheetRevisionView, 'items' | 'asOf'>): AnnotationView[] {
  const byId = new Map(annotations.map((annotation) => [annotation.id, annotation]))
  const cutoff = view.asOf ? Date.parse(view.asOf) : null
  return view.items.flatMap((item) => {
    const annotation = byId.get(item.annotationId)
    if (!annotation) return []
    const closed = item.state === 'closed'
    const doneLater = later(annotation.doneAt, cutoff)
    return [
      {
        ...annotation,
        status: statusThen(annotation, item),
        closedAt: closed ? annotation.closedAt : null,
        closedBy: closed ? annotation.closedBy : null,
        closedByName: closed ? annotation.closedByName : null,
        ...(doneLater ? { doneAt: null, doneBy: null, doneByName: null, doneHow: null, doneIn: null } : {}),
        ...(doneLater || later(annotation.sentAt, cutoff) ? { sentAt: null } : {}),
        notedBy: annotation.notedBy?.filter((note) => !later(note.notedAt, cutoff)),
        replies: annotation.replies.filter((reply) => !later(reply.createdAt, cutoff)),
        canEdit: false,
        canDelete: false,
      },
    ]
  })
}

export function closedInLine(item: SheetRevisionView['items'][number]): { how: 'closed' | 'dismissed'; revision: number } | null {
  if (item.state !== 'closed' || item.closedInRevision === null) return null
  return { how: item.closedHow === 'dismissed' ? 'dismissed' : 'closed', revision: item.closedInRevision }
}
