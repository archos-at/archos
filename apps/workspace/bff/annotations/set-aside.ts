import 'server-only'
import { ConflictError, ForbiddenError, NotFoundError, UnprocessableError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { Document } from '@/lib/db/schema/documents'
import { getAccessibleDocument } from '@/lib/documents/access'
import { loadRevisionLinks } from '@/lib/documents/revision-links-loader'
import { noteNotRaisedOnRunningChecks } from '@/lib/plan-checks/repository'
import { shelfReaderFor } from '@/lib/upload-screening/quarantine-reviewers'
import { isAgentKind } from '@/lib/agent-kind'
import { bestEffortInBackground } from '@/lib/best-effort'
import { PERSON, requireWritableDocument, type AnnotationActor } from './annotation-access'
import { announce, markEvent } from './annotation-events'
import { conflict } from './annotation-errors'
import { directoryNames, viewOf } from './annotation-views'
import { placeOnNewer, type CarriedPlace } from './carry-place'
import type { FindingState } from './finding'
import { findDocumentAnnotation } from './repository'
import { sameFinding, type FindingKey } from './set-aside-match'
import { notRaisedView } from './set-aside-view'
import { listSetAsideFindings, markSetAside, unmarkSetAside, type SetAsideRow } from './set-aside-repository'
import {
  SET_ASIDE_REFUSALS,
  setAsideRequestSchema,
  type NotRaisedView,
  type SetAsideRequest,
} from './set-aside-wire'
import type { AnnotationView } from './types'

export async function setAsideFinding(
  session: AuthorizedSession,
  documentId: string,
  annotationId: string,
  input: SetAsideRequest,
  actor: AnnotationActor = PERSON
): Promise<{ annotation: AnnotationView }> {
  const { reason, note } = setAsideRequestSchema.parse(input)
  const doc = await requireWritableDocument(session, documentId)
  const existing = await findDocumentAnnotation(session.organizationId, doc.id, annotationId)
  if (!existing) throw new NotFoundError()
  if (!existing.finding) {
    throw new UnprocessableError('Only a finding of a check is set aside; close an ordinary annotation with annotation-update.', {
      reason: SET_ASIDE_REFUSALS.notAFinding,
    })
  }
  if ((existing.status !== 'proposed' && existing.status !== 'open') || existing.delegatedBy) {
    throw new ConflictError('This finding is closed or being worked on; only a live one is set aside.', {
      reason: SET_ASIDE_REFUSALS.notLive,
    })
  }
  const row = await markSetAside({
    organizationId: session.organizationId,
    documentId: doc.id,
    annotationId,
    from: existing.status,
    reason,
    note: note ?? null,
    by: session.userId,
    at: new Date(),
  })
  if (!row) throw conflict()
  announce(session, doc.id, [annotationId], 'updated', actor)
  markEvent(session, 'annotation_closed', doc.id, {
    status: 'dismissed',
    by: actor.kind,
    author_kind: existing.authorKind,
    was: existing.status,
    set_aside: reason,
  })
  return { annotation: await viewOf(session, doc, annotationId) }
}

export async function undoSetAside(
  session: AuthorizedSession,
  documentId: string,
  annotationId: string,
  actor: AnnotationActor = PERSON
): Promise<{ annotation: AnnotationView }> {
  const doc = await requireWritableDocument(session, documentId)
  const existing = await findDocumentAnnotation(session.organizationId, doc.id, annotationId)
  if (!existing) throw new NotFoundError()
  if (existing.status !== 'dismissed' || !existing.setAsideReason) {
    throw new ConflictError('This finding is not set aside.', { reason: SET_ASIDE_REFUSALS.notSetAside })
  }
  const to = isAgentKind(existing.authorKind) && !existing.acceptedBy ? 'proposed' : 'open'
  const row = await unmarkSetAside({ organizationId: session.organizationId, documentId: doc.id, annotationId, to, at: new Date() })
  if (!row) throw conflict()
  announce(session, doc.id, [annotationId], 'updated', actor)
  markEvent(session, 'annotation_reopened', doc.id, { status: to, by: actor.kind, author_kind: existing.authorKind, was: 'dismissed' })
  return { annotation: await viewOf(session, doc, annotationId) }
}

export interface RaisedMark {
  page: number
  x: number
  y: number
  w?: number | null
  h?: number | null
  finding?: FindingState | null
  subject?: string | null
}

export interface HeldBack<T> {
  kept: T[]
  notRaised: NotRaisedView[]
}

export type PlaceOnNewer = (
  session: AuthorizedSession,
  older: Document,
  newer: Document,
  marks: readonly SetAsideRow[]
) => Promise<Map<string, CarriedPlace>>

async function earlierRevisions(session: AuthorizedSession, doc: Document): Promise<string[]> {
  const links = (await loadRevisionLinks(session, [doc], await shelfReaderFor(session, doc))).get(doc.id)
  const ids = [...(links?.supersedes ?? []), ...(links?.history ?? [])].map((ref) => ref.id)
  return [...new Set(ids)].filter((id) => id !== doc.id)
}

const readable = (session: AuthorizedSession, id: string): Promise<Document | null> =>
  getAccessibleDocument(session, id, 'read').catch((error: unknown) => {
    if (error instanceof NotFoundError || error instanceof ForbiddenError) return null
    throw error
  })

async function setAsideKeysOnThisSheet(
  session: AuthorizedSession,
  doc: Document,
  rows: readonly SetAsideRow[],
  place: PlaceOnNewer
): Promise<Array<{ row: SetAsideRow; key: FindingKey }>> {
  const keyOf = (row: SetAsideRow, at: CarriedPlace): { row: SetAsideRow; key: FindingKey } => ({
    row,
    key: { finding: row.finding as FindingState, subject: row.findingSubject, ...at },
  })
  const own = rows.filter((row) => row.documentId === doc.id).map((row) => keyOf(row, row))
  const byOlder = new Map<string, SetAsideRow[]>()
  for (const row of rows) if (row.documentId !== doc.id) byOlder.set(row.documentId, [...(byOlder.get(row.documentId) ?? []), row])
  const mapped = await Promise.all(
    [...byOlder].map(async ([olderId, olderRows]) => {
      const older = await readable(session, olderId)
      if (!older) return []
      const places = await place(session, older, doc, olderRows)
      return olderRows.flatMap((row) => {
        const at = places.get(row.id)
        return at ? [keyOf(row, at)] : []
      })
    })
  )
  return [...own, ...mapped.flat()]
}

/** A set-aside place the alignment cannot map matches nothing: the finding is raised rather than silently lost. */
export async function holdBackSetAside<T extends RaisedMark>(
  session: AuthorizedSession,
  doc: Document,
  marks: readonly T[],
  place: PlaceOnNewer = placeOnNewer
): Promise<HeldBack<T>> {
  const states = [...new Set(marks.flatMap((mark) => (mark.finding ? [mark.finding] : [])))]
  if (states.length === 0) return { kept: [...marks], notRaised: [] }
  const documentIds = [doc.id, ...(await earlierRevisions(session, doc))]
  const rows = await listSetAsideFindings(session.organizationId, documentIds, states)
  if (rows.length === 0) return { kept: [...marks], notRaised: [] }
  const keys = await setAsideKeysOnThisSheet(session, doc, rows, place)
  const kept: T[] = []
  const matched = new Map<string, SetAsideRow>()
  for (const mark of marks) {
    const raised = mark.finding
      ? { finding: mark.finding, subject: mark.subject ?? null, page: mark.page, x: mark.x, y: mark.y, w: mark.w ?? null, h: mark.h ?? null }
      : null
    const hit = raised ? keys.find(({ key }) => sameFinding(raised, key)) : undefined
    if (hit) matched.set(hit.row.id, hit.row)
    else kept.push(mark)
  }
  if (matched.size === 0) return { kept, notRaised: [] }
  const names = await directoryNames(session.organizationId)
  const notRaised = [...matched.values()].map((row) => notRaisedView(row, names.get(row.closedBy ?? '')?.name ?? null))
  bestEffortInBackground('note findings not raised on running plan checks', () =>
    noteNotRaisedOnRunningChecks(session.organizationId, doc.id, [...matched.keys()])
  )
  return { kept, notRaised }
}

export function setAsideEarlier(notRaised: readonly NotRaisedView[]): ConflictError {
  return new ConflictError('This finding was set aside earlier at this place and is not raised again; undo the set-aside to raise it.', {
    reason: SET_ASIDE_REFUSALS.setAsideEarlier,
    notRaised,
  })
}
