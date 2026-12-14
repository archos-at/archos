import 'server-only'
import { bestEffortInBackground } from '@/lib/best-effort'
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError, UnprocessableError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { DbTransaction } from '@/lib/db/executor'
import type { DocumentAnnotationRow } from '@/lib/db/schema/document-annotations'
import { getAccessibleDocument } from '@/lib/documents/access'
import { canWriteDocument } from '@/lib/documents/can-write'
import {
  deleteDocumentAnnotation,
  findDocumentAnnotation,
  insertDocumentAnnotations,
  listDocumentAnnotations,
  updateDocumentAnnotation,
  type AnnotationChanges,
  type AnnotationRecord,
} from './repository'
import { answerSetOnce } from './answer-annotation-repository'
import { findingChanges, toMark } from './mark-values'
import { keptReadingFor } from '@/lib/drawing-tape/kept-reading'
import { isTapeDocument } from '@/lib/drawing-tape/wire'
import { isDrawingRenditionSource } from '@/lib/documents/preview-types'
import { isCollaborationEnabled, isDrawingMeasureEnabled, isReviewInvitesEnabled, isReviewMeetingsEnabled } from '@/lib/authz/feature-flags'
import { onMarkDeleted } from './attention'
import { keepMentions, newlyMentioned, noLongerMentioned } from './mentions'
import { ANNOTATION_LIFECYCLE, dismissesByUpdate } from './lifecycles'
import { enqueueWake, wakeOutcomeOf, wakesEnabled, type EnqueuedWake } from './wake'
import { delegationEventId } from './wake-ids'
import { latestWakesFor } from './agent-work'
import { wakeSpansFor } from './wake-attribution'
import { auditDeletedWithMark, readTakeBack, settleTakenBack, type TakeBack } from './take-back'
import {
  annotationProposalSchema,
  compareAnnotations,
  createAnnotationRequestSchema,
  createReplyRequestSchema,
  MAX_PROPOSALS_PER_CALL,
  MAX_REPLIES_PER_ANNOTATION,
  updateAnnotationRequestSchema,
  type AnnotationListResponse,
  type AnnotationProposal,
  type AnnotationStatus,
  type AnnotationView,
  type CreateAnnotationRequest,
  type InternalAnnotation,
  type PersonKind,
  type UpdateAnnotationRequest,
  type WakeOutcome,
} from './types'
import { annotationBox } from './region'
import { createAnnotationBatchRequestSchema, type CreateAnnotationBatchRequest } from './batch-wire'
import { AGENT_KIND, isAgentKind } from '@/lib/agent-kind'
import {
  type AnnotationActor,
  PERSON,
  AGENT,
  mayDeleteMark,
  deleteRefusalOf,
  annotatable,
  requireAssignable,
  resolveAssignee,
  requireWritableDocument,
} from './annotation-access'
import {
  directoryNames,
  toView,
  linkedDocuments,
  carryWayOf,
  viewOf,
  documentAnnotationViews,
  withItsSitePhotos,
} from './annotation-views'
import { announce, markEvent, traceMove } from './annotation-events'
import { limitReached, conflict } from './annotation-errors'
import {
  spendMentions,
  traceWithdrawn,
  traceMentioned,
  traceSet,
  traceAssigned,
  traceChange,
} from './annotation-notifications'
import { delegationOfMark, delegationOf, takeBackAudit, auditHeldWake } from './annotation-delegation'
import { carryToCurrent, carryWhenSuperseded, versionNamed } from './annotation-carry'
import { undoCarry } from './carry-undo'
import { postReply } from './annotation-replies'
import { holdBackSetAside, setAsideEarlier } from './set-aside'
import { requireShareable } from '@/lib/drawing-reviews/service'
import { attachOwnDraftPhotos, discardPhotoFiles, requireOwnDraftPhotos } from '@/lib/annotation-photos/attach'
import { forgetBlobs } from '@/lib/files/blobs'
import { SET_ASIDE_REFUSALS, type NotRaisedView } from './set-aside-wire'
import { insertMarkViews, placeMarkViews } from './view-place'
import { snapshotFilesOf } from './viewpoint-repository'

export async function listAnnotations(session: AuthorizedSession, documentId: string): Promise<AnnotationListResponse> {
  const doc = await getAccessibleDocument(session, documentId, 'read')
  if (!annotatable(doc)) return { annotations: [], canAnnotate: false, canMeasure: false, pilotiWakes: false, canMention: false }
  const [records, writable, names] = await Promise.all([
    listDocumentAnnotations(session.organizationId, doc.id),
    canWriteDocument(session, doc.id),
    directoryNames(session.organizationId),
  ])
  const annotations = (await documentAnnotationViews(session, doc, records, { writable, names })).sort(compareAnnotations)
  const entitled = isDrawingMeasureEnabled(session)
  const canMeasure = entitled && isTapeDocument(doc)
  return {
    annotations,
    canAnnotate: writable,
    canMeasure,
    measureNeedsPdf: entitled && !canMeasure && isDrawingRenditionSource(doc),
    pilotiWakes: wakesEnabled(session),
    canInvite: writable && isReviewInvitesEnabled(session),
    canMeet: writable && isReviewMeetingsEnabled(session),
    canMention: isCollaborationEnabled(session),
  }
}

export async function createAnnotation(
  session: AuthorizedSession,
  documentId: string,
  input: CreateAnnotationRequest,
  actor: AnnotationActor = PERSON,
  from?: { answerMessageId: string; versionId: string | null }
): Promise<{ annotation: AnnotationView }> {
  const parsed = createAnnotationRequestSchema.parse(input)
  const doc = await requireWritableDocument(session, documentId)
  const held = await holdBackSetAside(session, doc, [parsed])
  if (held.notRaised.length > 0) throw setAsideEarlier(held.notRaised)
  if (parsed.assigneeUserId) await requireAssignable(session, doc, parsed.assigneeUserId)
  if (parsed.sharedWith?.length) await requireShareable(session, doc, parsed.sharedWith)
  const photoIds = await requireOwnDraftPhotos({ organizationId: session.organizationId, documentId: doc.id, addedBy: session.userId }, parsed.photoIds)
  const mentions = await keepMentions(session, doc, parsed.body, parsed.mentions ?? [], { agent: false, sharedWith: parsed.sharedWith })
  const [view] = await placeMarkViews(session, doc, [parsed.viewpoint])
  const reading = await keptReadingFor(session, doc, parsed)
  const versionId = await versionNamed(session, doc, parsed.versionId)
  const mentioned = await spendMentions(session, newlyMentioned(mentions, [], session.userId), false)
  const values = {
    organizationId: session.organizationId,
    documentId: doc.id,
    versionId,
    authorKind: 'person' as const,
    createdBy: session.userId,
    ...(from && { checkedVersionId: from.versionId }),
    marks: [
      {
        ...toMark({ ...parsed, mentions, reading }),
        ...(parsed.viewpoint ? { anchor: 'view' as const } : {}),
        ...(from && { answerMessageId: from.answerMessageId }),
      },
    ],
  }
  const afterInsert = async (tx: DbTransaction, [created]: DocumentAnnotationRow[]) => {
    await insertMarkViews(tx, [created], [view], {
      organizationId: session.organizationId,
      documentId: doc.id,
      versionId,
      createdBy: session.userId,
      origin: 'captured',
    })
    if (photoIds.length > 0) {
      await attachOwnDraftPhotos(tx, {
        organizationId: session.organizationId,
        documentId: doc.id,
        addedBy: session.userId,
        photoIds,
        annotationId: created.id,
        replyId: null,
      })
    }
  }
  const needsTx = parsed.viewpoint !== undefined || photoIds.length > 0
  const [row] = await (needsTx ? insertDocumentAnnotations(values, afterInsert) : insertDocumentAnnotations(values))
    .catch(answerSetOnce)
    .catch(limitReached)
  announce(session, doc.id, [row.id], 'created', { ...actor, kind: 'person' })
  const facts = { author_kind: 'person', kind: row.kind, status: row.status, anchor: row.anchor, ...(from && { from: 'answer' }) }
  markEvent(session, 'annotation_created', doc.id, facts)
  if (row.assigneeUserId) traceAssigned(session, doc, row, null, PERSON)
  traceMentioned(session, doc, row, mentioned, row.body, mentions, row.assigneeUserId)
  traceSet(session, doc, 'created', [{ ...row, toldOtherwise: [row.assigneeUserId, ...mentioned] }])
  return (await carryWhenSuperseded(session, doc, row, actor)) ?? { annotation: await viewOf(session, doc, row.id) }
}

export async function createAnnotationBatch(
  session: AuthorizedSession,
  documentId: string,
  input: CreateAnnotationBatchRequest,
  actor: AnnotationActor = PERSON
): Promise<{ annotations: AnnotationView[]; notRaised: NotRaisedView[] }> {
  const parsed = createAnnotationBatchRequestSchema.parse(input)
  const doc = await requireWritableDocument(session, documentId)
  await placeMarkViews(session, doc, parsed.annotations.map(() => undefined))
  const held = await holdBackSetAside(
    session,
    doc,
    parsed.annotations.map((mark) => ({ ...mark, findingGroupId: parsed.findingGroupId }))
  )
  const marks = held.kept
  if (marks.length === 0) return { annotations: [], notRaised: held.notRaised }
  const rows = await insertDocumentAnnotations({
    organizationId: session.organizationId,
    documentId: doc.id,
    versionId: doc.publishedVersionId ?? null,
    authorKind: 'person',
    createdBy: session.userId,
    marks: marks.map((mark) => toMark(mark)),
  }).catch(limitReached)
  const ids = rows.map((row) => row.id)
  announce(session, doc.id, ids, 'created', { ...actor, kind: 'person' })
  for (const row of rows) {
    markEvent(session, 'annotation_created', doc.id, { author_kind: 'person', kind: row.kind, status: row.status })
    if (row.assigneeUserId) traceAssigned(session, doc, row, null, PERSON)
  }
  traceSet(session, doc, 'created', rows.map((row) => ({ ...row, toldOtherwise: [row.assigneeUserId] })))
  const records = (await listDocumentAnnotations(session.organizationId, doc.id)).filter((record) => ids.includes(record.id))
  const annotations = await documentAnnotationViews(session, doc, records, { writable: true })
  return { annotations: annotations.sort(compareAnnotations), notRaised: held.notRaised }
}

export async function proposeAnnotations(
  session: AuthorizedSession,
  documentId: string,
  proposals: readonly AnnotationProposal[]
): Promise<{ annotations: AnnotationView[]; notRaised: NotRaisedView[] }> {
  return insertAgentMarks(session, documentId, proposals, null)
}

export async function setAnnotationsForAsker(
  session: AuthorizedSession,
  documentId: string,
  marks: readonly AnnotationProposal[]
): Promise<{ annotations: AnnotationView[]; notRaised: NotRaisedView[] }> {
  return insertAgentMarks(session, documentId, marks, session.userId)
}

async function insertAgentMarks(
  session: AuthorizedSession,
  documentId: string,
  proposals: readonly AnnotationProposal[],
  acceptedBy: string | null
): Promise<{ annotations: AnnotationView[]; notRaised: NotRaisedView[] }> {
  if (proposals.length === 0 || proposals.length > MAX_PROPOSALS_PER_CALL) {
    throw new BadRequestError(`Between 1 and ${MAX_PROPOSALS_PER_CALL} marks per call.`)
  }
  const doc = await requireWritableDocument(session, documentId)
  const held = await holdBackSetAside(session, doc, proposals.map((proposal) => annotationProposalSchema.parse(proposal)))
  const parsed = held.kept
  if (parsed.length === 0) return { annotations: [], notRaised: held.notRaised }
  const views = await placeMarkViews(session, doc, parsed.map((mark) => mark.viewpoint))
  const readings = await Promise.all(parsed.map((mark) => keptReadingFor(session, doc, mark)))
  const versionId = doc.publishedVersionId ?? null
  const rows = await insertDocumentAnnotations(
    {
      organizationId: session.organizationId,
      documentId: doc.id,
      versionId,
      authorKind: AGENT_KIND,
      createdBy: session.userId,
      acceptedBy,
      marks: parsed.map((mark, index) => ({
        ...toMark({ ...mark, reading: readings[index] }),
        ...(mark.viewpoint ? { anchor: 'view' as const } : {}),
      })),
    },
    (tx, created) =>
      insertMarkViews(tx, created, views, {
        organizationId: session.organizationId,
        documentId: doc.id,
        versionId,
        createdBy: session.userId,
        origin: 'captured',
      })
  ).catch(limitReached)
  const ids = rows.map((row) => row.id)
  announce(session, doc.id, ids, 'created', AGENT)
  for (const row of rows) {
    markEvent(session, 'annotation_created', doc.id, { author_kind: AGENT_KIND, kind: row.kind, status: row.status, anchor: row.anchor })
  }
  if (acceptedBy) {
    traceSet(
      session,
      doc,
      'created_piloti',
      rows.map((row) => ({ ...row, toldOtherwise: row.kind === 'question' ? [row.assigneeUserId] : [] }))
    )
  }
  const names = await directoryNames(session.organizationId)
  const records = await listDocumentAnnotations(session.organizationId, doc.id)
  const annotations = records
    .filter((record) => ids.includes(record.id))
    .map((record) => toView(record, doc, session, true, names))
  return { annotations, notRaised: held.notRaised }
}

export function transition(
  from: AnnotationStatus,
  to: 'open' | 'resolved' | 'dismissed',
  record: Pick<AnnotationRecord, 'acceptedBy' | 'authorKind'>,
  userId: string,
  now: Date
): NonNullable<AnnotationChanges['transition']> {
  const closed = { closedBy: userId, closedAt: now }
  const reopened = { closedBy: null, closedAt: null }
  const acceptance = record.acceptedBy ? {} : { acceptedBy: userId, acceptedAt: now }
  if (!ANNOTATION_LIFECYCLE.canTransition(from, to) || (to === 'dismissed' && !dismissesByUpdate(from))) {
    throw new ConflictError(`An Anmerkung cannot go from ${from} to ${to}.`)
  }
  const undone = { doneBy: null, doneAt: null, doneHow: null, doneIn: null, sentAt: null }
  if (to === 'resolved') return { status: to, ...closed }
  if (to === 'dismissed') return { status: to, ...closed, ...undone }
  const accepts = from === 'proposed' || (from === 'dismissed' && isAgentKind(record.authorKind))
  return { status: 'open', ...reopened, ...undone, ...(accepts ? acceptance : {}) }
}

const ANMERKUNG_FIELDS = ['kind', 'assigneeUserId', 'dueOn'] as const

export async function updateAnnotation(
  session: AuthorizedSession,
  documentId: string,
  annotationId: string,
  input: UpdateAnnotationRequest,
  actor: AnnotationActor = PERSON
): Promise<{ annotation: AnnotationView; wake?: WakeOutcome }> {
  const parsed = updateAnnotationRequestSchema.parse(input)
  const doc = await requireWritableDocument(session, documentId)
  const existing = await findDocumentAnnotation(session.organizationId, doc.id, annotationId)
  if (!existing) throw new NotFoundError()
  if (parsed.expectedStatus && parsed.expectedStatus !== existing.status) throw conflict()
  if (parsed.carryToCurrent) return carryToCurrent(session, doc, existing, actor)
  if (parsed.undoCarry) return undoCarry(session, doc, existing, actor)
  const anmerkungField = existing.kind === 'change' ? ANMERKUNG_FIELDS.find((field) => parsed[field] !== undefined) : undefined
  if (anmerkungField) {
    throw new UnprocessableError('A change belongs to the comparison that found it, not to the Anmerkungen.', { field: anmerkungField, reason: 'change' })
  }
  if (parsed.assigneeUserId) await requireAssignable(session, doc, parsed.assigneeUserId)
  if (existing.setAsideReason && parsed.finding === null) {
    throw new UnprocessableError('A finding set aside stays a finding; undo the set-aside first.', { reason: SET_ASIDE_REFUSALS.notSetAside })
  }
  const finding = findingChanges(existing, parsed)
  const mentions =
    parsed.body === undefined
      ? undefined
      : await keepMentions(session, doc, parsed.body, parsed.mentions ?? existing.mentions, {
          agent: false,
          sharedWith: parsed.sharedWith ?? existing.sharedWith,
        })
  const closes = parsed.status === 'resolved' || parsed.status === 'dismissed'
  const mentioned =
    mentions && !closes ? await spendMentions(session, newlyMentioned(mentions, existing.mentions, session.userId), false) : []
  const withdrawn = mentions
    ? noLongerMentioned(existing.mentions, [mentions, ...existing.replies.map((reply) => reply.mentions)])
    : []

  const now = new Date()
  if (parsed.done !== undefined && (existing.kind === 'change' || existing.status !== 'open')) {
    throw new ConflictError('Only open work is marked done.')
  }
  if (parsed.sharedWith !== undefined) await requireShareable(session, doc, parsed.sharedWith)
  const changes: AnnotationChanges = {
    ...(parsed.kind !== undefined && { kind: parsed.kind }),
    ...(parsed.title !== undefined && { title: parsed.title }),
    ...(parsed.sharedWith !== undefined && { sharedWith: [...new Set(parsed.sharedWith)] }),
    ...(parsed.done !== undefined && {
      done: parsed.done
        ? { doneBy: session.userId, doneAt: now, doneHow: parsed.done.how, doneIn: parsed.done.in ?? null, sentAt: null }
        : { doneBy: null, doneAt: null, doneHow: null, doneIn: null, sentAt: null },
    }),
    ...(parsed.body !== undefined && { body: parsed.body }),
    ...(mentions !== undefined && { mentions }),
    ...(parsed.basis !== undefined && { basis: parsed.basis }),
    ...(parsed.assigneeUserId !== undefined && { assigneeUserId: parsed.assigneeUserId }),
    ...(parsed.dueOn !== undefined && { dueOn: parsed.dueOn }),
    ...finding,
  }
  const moves = parsed.status !== undefined && parsed.status !== existing.status
  if (moves && parsed.status) {
    const moved = transition(existing.status, parsed.status, existing, session.userId, now)
    changes.transition = existing.setAsideReason ? { ...moved, setAsideReason: null, setAsideNote: null } : moved
  }
  const delegation = delegationOf(session, existing, { ...parsed, status: moves ? parsed.status : undefined }, actor, now)
  if (delegation) changes.delegation = delegation
  if (Object.keys(changes).length === 0) return { annotation: await viewOf(session, doc, annotationId) }

  const delegating = delegation?.delegatedBy ? delegation.delegatedAt : null
  const ended = delegation && delegation.delegatedBy === null ? delegationOfMark(session, doc.id, existing) : null
  const stopTurn = actor.kind === 'person'
  const enqueued: { wake: EnqueuedWake | null; takeBack: TakeBack | null } = { wake: null, takeBack: null }
  const updated = await updateDocumentAnnotation(
    session.organizationId,
    doc.id,
    annotationId,
    existing.status,
    changes,
    delegating || ended
      ? async (tx) => {
          if (ended) enqueued.takeBack = await readTakeBack(tx, ended, { stopTurn })
          if (!delegating) return
          enqueued.wake = await enqueueWake(tx, {
            organizationId: session.organizationId,
            documentId: doc.id,
            annotationId,
            trigger: 'assigned',
            eventId: delegationEventId(annotationId, delegating),
            actor: { userId: session.userId, email: session.email || null },
          })
        }
      : undefined
  )
  if (!updated) throw conflict()
  announce(session, doc.id, [annotationId], 'updated', actor)
  auditHeldWake(session, doc.id, annotationId, 'assigned', enqueued.wake)
  if (ended && enqueued.takeBack) {
    const { takeBack } = enqueued
    const by = takeBackAudit(session, doc, existing, actor)
    await settleTakenBack(ended, takeBack, { stopTurn }, by).catch((error: unknown) =>
      console.warn('[annotations] could not keep a taken-back wake from starting:', error)
    )
  }
  traceChange(
    session,
    doc,
    existing,
    {
      id: annotationId,
      number: existing.number,
      body: changes.body ?? existing.body,
      assigneeUserId: changes.assigneeUserId !== undefined ? changes.assigneeUserId : existing.assigneeUserId,
      status: changes.transition?.status ?? existing.status,
      dueOn: changes.dueOn !== undefined ? changes.dueOn : existing.dueOn,
    },
    actor
  )
  if (actor.kind === 'person' && moves) {
    traceMove(session, { id: doc.id, projectId: doc.projectId ?? null }, annotationId, existing, parsed.status)
  }
  const reopens = parsed.status === 'open' && (existing.status === 'resolved' || existing.status === 'dismissed')
  if (moves && parsed.status && (closes || reopens)) {
    const event = reopens ? 'annotation_reopened' : 'annotation_closed'
    markEvent(session, event, doc.id, { status: parsed.status, by: actor.kind, author_kind: existing.authorKind, was: existing.status })
  }
  traceMentioned(
    session,
    doc,
    existing,
    mentioned,
    changes.body ?? existing.body,
    mentions ?? existing.mentions,
    changes.assigneeUserId !== undefined && changes.assigneeUserId !== existing.assigneeUserId ? changes.assigneeUserId : null
  )
  traceWithdrawn(session, annotationId, withdrawn)
  const annotation = await viewOf(session, doc, annotationId)
  return delegating ? { annotation, wake: wakeOutcomeOf(enqueued.wake) } : { annotation }
}

export async function deleteAnnotation(
  session: AuthorizedSession,
  documentId: string,
  annotationId: string,
  actor: AnnotationActor = PERSON
): Promise<null> {
  const doc = await requireWritableDocument(session, documentId)
  const existing = await findDocumentAnnotation(session.organizationId, doc.id, annotationId)
  if (!existing) throw new NotFoundError()
  if (!mayDeleteMark(existing, session.userId)) {
    throw new ForbiddenError('Only the person who set an Anmerkung can delete it. Resolve or dismiss it instead.')
  }
  const refused = deleteRefusalOf(existing)
  if (refused === 'discussed') {
    throw new ConflictError('Somebody else has answered in this thread. Resolve the Anmerkung instead.', {
      reason: 'mark-discussed',
    })
  }
  if (refused === 'carried') {
    throw new ConflictError('This Anmerkung was carried on between documents. Resolve it instead.', {
      reason: 'mark-carried',
    })
  }
  const ended = delegationOfMark(session, doc.id, existing)
  const stopTurn = actor.kind === 'person'
  const found: { takeBack: TakeBack | null } = { takeBack: null }
  const pictures = existing.anchor === 'view' ? await snapshotFilesOf(session.organizationId, annotationId) : []
  await deleteDocumentAnnotation(
    session.organizationId,
    doc.id,
    annotationId,
    ended
      ? async (tx) => {
          found.takeBack = await readTakeBack(tx, ended, { stopTurn })
        }
      : undefined
  )
  announce(session, doc.id, [annotationId], 'deleted', actor)
  if (found.takeBack) auditDeletedWithMark(found.takeBack, takeBackAudit(session, doc, existing, actor))
  bestEffortInBackground('clear the deleted mark’s rows', () =>
    onMarkDeleted({ organizationId: session.organizationId, annotationId })
  )
  if (existing.photos?.length) bestEffortInBackground('discard the deleted mark’s photos', () => discardPhotoFiles(existing.photos ?? []))
  if (pictures.length > 0) {
    bestEffortInBackground('discard the deleted mark’s view pictures', async () => {
      await forgetBlobs(session.organizationId, pictures)
    })
  }
  return null
}

export async function readAnnotation(
  session: AuthorizedSession,
  documentId: string,
  annotationId: string
): Promise<AnnotationView> {
  const doc = await getAccessibleDocument(session, documentId, 'read')
  const record = annotatable(doc) ? await findDocumentAnnotation(session.organizationId, doc.id, annotationId) : null
  if (!record) throw new NotFoundError()
  const [writable, names, wakes, work, linked] = await Promise.all([
    canWriteDocument(session, doc.id),
    directoryNames(session.organizationId),
    wakeSpansFor(session.organizationId, doc.id, [record]),
    latestWakesFor(session.organizationId, doc.id, record.id),
    linkedDocuments(session, [record]),
  ])
  const carryWay = writable ? await carryWayOf(session, doc, [record]) : null
  return withItsSitePhotos(session, doc, toView(record, doc, session, writable, names, wakes, work, linked, carryWay))
}

export interface AskedChange {
  status?: 'open' | 'resolved' | 'dismissed'
  assignee?: string | null
  dueOn?: string | null
  kind?: PersonKind
  body?: string
  expectedStatus?: AnnotationStatus
}

const CHANGEABLE = ['status', 'assigneeUserId', 'dueOn', 'kind', 'body'] as const
export type ChangeableField = (typeof CHANGEABLE)[number]

export const changedFields = (before: AnnotationView, after: AnnotationView): ChangeableField[] =>
  CHANGEABLE.filter((field) => before[field] !== after[field])

export async function updateAnnotationForAsker(
  session: AuthorizedSession,
  documentId: string,
  annotationId: string,
  change: AskedChange,
  note: string
): Promise<{ before: AnnotationView; after: AnnotationView; changed: ChangeableField[] }> {
  const { body: noteBody } = createReplyRequestSchema.parse({ body: note })
  const doc = await requireWritableDocument(session, documentId)
  const before = await viewOf(session, doc, annotationId)
  if (change.expectedStatus && change.expectedStatus !== before.status) throw conflict()
  if (before.replies.length >= MAX_REPLIES_PER_ANNOTATION) {
    throw new UnprocessableError(`A thread carries at most ${MAX_REPLIES_PER_ANNOTATION} replies.`)
  }
  const assigneeUserId =
    change.assignee === undefined || change.assignee === null
      ? change.assignee
      : await resolveAssignee(session, doc, change.assignee)
  const { annotation: after } = await updateAnnotation(
    session,
    doc.id,
    annotationId,
    {
      ...(change.status !== undefined && { status: change.status }),
      ...(assigneeUserId !== undefined && { assigneeUserId }),
      ...(change.dueOn !== undefined && { dueOn: change.dueOn }),
      ...(change.kind !== undefined && { kind: change.kind }),
      ...(change.body !== undefined && { body: change.body }),
      expectedStatus: change.expectedStatus ?? before.status,
    },
    AGENT
  )
  const changed = changedFields(before, after)
  if (changed.length === 0) return { before, after, changed }
  await postReply(session, doc.id, annotationId, { body: noteBody }, AGENT)
  return { before, after: await viewOf(session, doc, annotationId), changed }
}

export async function listAnnotationsForAgent(
  session: AuthorizedSession,
  documentId: string
): Promise<{ documentId: string; annotations: InternalAnnotation[] }> {
  const { annotations } = await listAnnotations(session, documentId)
  return {
    documentId,
    annotations: annotations.map((annotation) => ({
      id: annotation.id,
      number: annotation.number,
      page: annotation.page,
      shape: annotation.shape,
      box: annotationBox(annotation),
      points: annotation.points ?? null,
      reading: annotation.reading ?? null,
      kind: annotation.kind,
      status: annotation.status,
      authorKind: annotation.authorKind,
      body: annotation.body,
      basis: annotation.basis,
      finding: annotation.finding,
      alsoIn: (annotation.alsoIn ?? []).map(({ documentName, number, page }) => ({ documentName, number, page })),
      assigneeName: annotation.assigneeName,
      dueOn: annotation.dueOn,
      onCurrentRevision: annotation.onCurrentRevision,
      createdByName: annotation.createdByName,
      createdAt: annotation.createdAt,
      replies: annotation.replies.map((reply) => ({
        authorKind: reply.authorKind,
        body: reply.body,
        createdByName: reply.createdByName,
      })),
    })),
  }
}

export type { AnnotationActor } from './annotation-access'
export { AGENT, deleteRefusalOf, resolveAssignee } from './annotation-access'
export { documentAnnotationViews, annotationDirectory } from './annotation-views'
export { replyToAnnotation, deleteReply, editReply, deleteOwnReply } from './annotation-replies'
