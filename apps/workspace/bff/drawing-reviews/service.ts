import 'server-only'
import { inArray, and, eq } from 'drizzle-orm'
import { ConflictError, ForbiddenError, NotFoundError, UnprocessableError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { FeatureDisabledError } from '@/lib/authz/feature-disabled-error'
import { FEATURE_FLAGS, isReviewInvitesEnabled } from '@/lib/authz/feature-flags'
import { getDb } from '@/lib/db'
import { reviewGuests } from '@/lib/db/schema/drawing-reviews'
import type { AnnotationBulkNoteRow } from '@/lib/db/schema/revision-comparisons'
import type { Document } from '@/lib/db/schema/documents'
import { withTenant } from '@/lib/db/tenant-context'
import { getAccessibleDocument } from '@/lib/documents/access'
import { mayOpenDocument } from '@/lib/documents/may-open'
import { loadOrganizationDirectory } from '@/lib/sharing/directory'
import { requireWritableDocument } from '@/lib/annotations/annotation-access'
import { announce } from '@/lib/annotations/annotation-events'
import { onMarkNudged, onMarksSentDone } from '@/lib/annotations/attention'
import { findDocumentAnnotation, listDocumentAnnotations } from '@/lib/annotations/repository'
import { sitePhotosOfMarks } from '@/lib/annotations/site-photo-evidence'
import type { MarkSitePhotoView } from '@/lib/annotations/site-photo-verdicts'
import { CHANGE_GUARDS, SHARED_WITH_ALL } from '@/lib/annotations/types'
import { assignInks } from '@/lib/person-inks/repository'
import {
  findReview,
  insertNotes,
  insertReview,
  markSent,
  readPreviousVisit,
  recordResponse,
  recordVisit,
  updateReview,
  type ReviewPersonValues,
  type ReviewRecord,
} from './repository'
import {
  isGuestId,
  noteChangesRequestSchema,
  reviewResponseRequestSchema,
  sendDoneRequestSchema,
  startReviewRequestSchema,
  updateReviewRequestSchema,
  type DocumentReviewResponse,
  type NoteChangesRequest,
  type NoteChangesResponse,
  type ReviewPersonInput,
  type ReviewResponseRequest,
  type ReviewView,
  type SendDoneRequest,
  type StartReviewRequest,
  type UpdateReviewRequest,
} from './wire'
import { holderOf } from './holder'
import { onRoundAnswered, onRoundChanged } from './review-notices'
import type { BulkNoteView } from './changes-wire'

export { isGuestId }

export function reviewView(record: ReviewRecord, inks: ReadonlyMap<string, number> = new Map()): ReviewView {
  return {
    id: record.id,
    documentId: record.documentId,
    revisionNumber: record.revisionNumber,
    dueOn: record.dueOn,
    note: record.note,
    startedBy: record.startedBy,
    startedAt: record.startedAt.toISOString(),
    closedAt: record.closedAt ? record.closedAt.toISOString() : null,
    people: record.people.map((person) => ({
      personId: person.personId,
      name: person.name,
      role: person.role,
      label: person.label,
      external: person.external,
      response: person.response,
      responseNote: person.responseNote,
      respondedAt: person.respondedAt ? person.respondedAt.toISOString() : null,
      ink: inks.get(person.personId) ?? null,
    })),
  }
}

async function inkedReviewView(organizationId: string, record: ReviewRecord): Promise<ReviewView> {
  const inks = await assignInks(
    organizationId,
    record.people.map((person) => person.personId)
  ).catch((error: unknown) => {
    console.warn('[drawing-reviews] the inks of a review’s people could not be read:', error)
    return new Map<string, number>()
  })
  return reviewView(record, inks)
}

export async function openReviewOf(organizationId: string, documentId: string): Promise<ReviewRecord | null> {
  const review = await findReview(organizationId, documentId)
  return review && !review.closedAt ? review : null
}

export async function reviewPeopleNames(organizationId: string, documentId: string): Promise<Map<string, { name: string }>> {
  const review = await openReviewOf(organizationId, documentId).catch(() => null)
  return new Map((review?.people ?? []).map((person) => [person.personId, { name: person.name }]))
}

async function guestsOf(organizationId: string, ids: readonly string[]) {
  if (ids.length === 0) return []
  return withTenant({ organizationId }, () =>
    getDb()
      .select()
      .from(reviewGuests)
      .where(and(eq(reviewGuests.organizationId, organizationId), inArray(reviewGuests.id, [...ids])))
  )
}

async function resolvePeople(session: AuthorizedSession, doc: Document, people: readonly ReviewPersonInput[]): Promise<ReviewPersonValues[]> {
  const ids = people.map((person) => person.personId)
  if (new Set(ids).size !== ids.length) throw new UnprocessableError('A person is in a review once.', { field: 'people' })
  const guestIds = ids.filter(isGuestId)
  const memberIds = ids.filter((id) => !isGuestId(id))
  const [guests, directory, mayOpen] = await Promise.all([
    guestsOf(session.organizationId, guestIds),
    loadOrganizationDirectory(session.organizationId),
    mayOpenDocument(session, doc, memberIds),
  ])
  return people.map((person) => {
    if (isGuestId(person.personId)) {
      const guest = guests.find((row) => row.id === person.personId)
      if (!guest) throw new UnprocessableError('That guest is not known to this office.', { field: 'people', reason: 'guest-unknown' })
      return { personId: guest.id, name: guest.name, role: person.role, label: person.label ?? guest.company ?? null, external: true }
    }
    if (!mayOpen.has(person.personId)) {
      throw new UnprocessableError('Someone in the review cannot open this document.', { field: 'people', reason: 'cannot-open' })
    }
    const name = directory.get(person.personId)?.name ?? person.personId
    return { personId: person.personId, name, role: person.role, label: person.label ?? null, external: false }
  })
}

export async function readDocumentReview(session: AuthorizedSession, documentId: string): Promise<DocumentReviewResponse> {
  const doc = await getAccessibleDocument(session, documentId, 'read')
  const [review, previous] = await Promise.all([
    findReview(session.organizationId, doc.id),
    readPreviousVisit(session.organizationId, doc.id, session.userId),
  ])
  return {
    review: review ? await inkedReviewView(session.organizationId, review) : null,
    previousVisitAt: previous ? previous.toISOString() : null,
  }
}

function requireInvites(session: AuthorizedSession): void {
  if (!isReviewInvitesEnabled(session)) throw new FeatureDisabledError(FEATURE_FLAGS.reviewInvites)
}

function noOpenRound(session: AuthorizedSession, action: 'change' | 'respond to'): NotFoundError {
  const next = isReviewInvitesEnabled(session)
    ? 'Start a round on it first.'
    : `Starting one needs the ${FEATURE_FLAGS.reviewInvites} feature, which is not switched on for this organization.`
  return new NotFoundError(`This sheet has no open review round to ${action}. ${next}`)
}

export async function startReview(session: AuthorizedSession, documentId: string, input: StartReviewRequest): Promise<{ review: ReviewView }> {
  const parsed = startReviewRequestSchema.parse(input)
  requireInvites(session)
  const doc = await requireWritableDocument(session, documentId)
  const people = await resolvePeople(session, doc, parsed.people)
  const id = await insertReview({
    organizationId: session.organizationId,
    documentId: doc.id,
    versionId: doc.publishedVersionId ?? null,
    dueOn: parsed.dueOn ?? null,
    note: parsed.note ?? null,
    startedBy: session.userId,
    people,
  })
  if (!id) throw new ConflictError('This sheet already has an open review.')
  announce(session, doc.id, [], 'updated', { kind: 'person' })
  const round = (await findReview(session.organizationId, doc.id)) as ReviewRecord
  await onRoundChanged(doc, null, round, session.userId)
  return { review: await inkedReviewView(session.organizationId, round) }
}

export async function changeReview(session: AuthorizedSession, documentId: string, input: UpdateReviewRequest): Promise<{ review: ReviewView }> {
  const parsed = updateReviewRequestSchema.parse(input)
  if (parsed.people) requireInvites(session)
  const doc = await requireWritableDocument(session, documentId)
  const review = await openReviewOf(session.organizationId, doc.id)
  if (!review) throw noOpenRound(session, 'change')
  const people = parsed.people ? await resolvePeople(session, doc, parsed.people) : undefined
  const done = await updateReview({
    organizationId: session.organizationId,
    reviewId: review.id,
    dueOn: parsed.dueOn,
    note: parsed.note,
    people,
    close: parsed.close ? { by: session.userId, at: new Date() } : undefined,
    by: session.userId,
  })
  if (!done) throw new ConflictError('The review was closed in the meantime.')
  announce(session, doc.id, [], 'updated', { kind: 'person' })
  const round = (await findReview(session.organizationId, doc.id)) as ReviewRecord
  await onRoundChanged(doc, review, round, session.userId)
  return { review: await inkedReviewView(session.organizationId, round) }
}

export async function respondToReview(
  session: AuthorizedSession,
  documentId: string,
  input: ReviewResponseRequest,
  personId: string = session.userId
): Promise<{ review: ReviewView }> {
  const parsed = reviewResponseRequestSchema.parse(input)
  const doc = await getAccessibleDocument(session, documentId, 'read')
  const review = await openReviewOf(session.organizationId, doc.id)
  if (!review) throw noOpenRound(session, 'respond to')
  const ok = await recordResponse({
    organizationId: session.organizationId,
    reviewId: review.id,
    personId,
    response: parsed.response,
    note: parsed.note ?? null,
    at: new Date(),
  })
  if (!ok) throw new ForbiddenError('Only who owes a response to this revision gives one.')
  announce(session, doc.id, [], 'updated', { kind: 'person' })
  const round = (await findReview(session.organizationId, doc.id)) as ReviewRecord
  await onRoundAnswered(doc, round, personId)
  return { review: await inkedReviewView(session.organizationId, round) }
}

export async function visitReview(session: AuthorizedSession, documentId: string, personId: string = session.userId): Promise<{ previousVisitAt: string | null }> {
  const doc = await getAccessibleDocument(session, documentId, 'read')
  const previous = await recordVisit(session.organizationId, doc.id, personId, new Date())
  return { previousVisitAt: previous ? previous.toISOString() : null }
}

export async function sendDone(session: AuthorizedSession, documentId: string, input: SendDoneRequest): Promise<{ sent: string[] }> {
  const { to } = sendDoneRequestSchema.parse(input)
  const doc = await requireWritableDocument(session, documentId)
  const sent = await markSent(session.organizationId, doc.id, session.userId, to, new Date())
  if (sent.length === 0) return { sent }
  announce(session, doc.id, sent, 'updated', { kind: 'person' })
  const records = (await listDocumentAnnotations(session.organizationId, doc.id)).filter((record) => sent.includes(record.id))
  void onMarksSentDone({
    organizationId: session.organizationId,
    documentId: doc.id,
    projectId: doc.projectId ?? null,
    actorUserId: session.userId,
    to,
    marks: records.map((record) => ({ annotationId: record.id, annotationNumber: record.number, markText: record.title ?? record.body })),
  })
  return { sent }
}

const GUARDED: ReadonlySet<string> = new Set(CHANGE_GUARDS)

export async function noteChanges(
  session: AuthorizedSession,
  documentId: string,
  input: NoteChangesRequest,
  personId: string = session.userId
): Promise<NoteChangesResponse> {
  const parsed = noteChangesRequestSchema.parse(input)
  const doc = await getAccessibleDocument(session, documentId, 'read')
  const records = (await listDocumentAnnotations(session.organizationId, doc.id)).filter(
    (record) => record.kind === 'change' && parsed.annotationIds.includes(record.id)
  )
  const needsALook = parsed.bulk ? records.filter((record) => record.change?.guard && GUARDED.has(record.change.guard)) : []
  const noting = records.filter((record) => !needsALook.includes(record)).map((record) => record.id)
  const bulk = parsed.bulk
    ? { groupedBy: parsed.group?.by ?? ('all' as const), label: parsed.group?.label ?? null, skipped: needsALook.length }
    : null
  const { noted, bulkNote } = await insertNotes(session.organizationId, doc.id, personId, noting, new Date(), bulk)
  if (noted.length > 0) announce(session, doc.id, noted, 'updated', { kind: 'person' })
  return { noted, needsALook: needsALook.map((record) => record.id), bulkNote: bulkNote ? bulkNoteView(bulkNote) : null }
}

export function bulkNoteView(row: AnnotationBulkNoteRow): BulkNoteView {
  return {
    id: row.id,
    personId: row.personId,
    groupedBy: row.groupedBy,
    label: row.label,
    noted: row.noted,
    skipped: row.skipped,
    notedAt: row.notedAt.toISOString(),
  }
}

export { holderOf }

export async function remindHolder(session: AuthorizedSession, documentId: string, annotationId: string): Promise<{ reminded: string }> {
  const doc = await requireWritableDocument(session, documentId)
  const record = await findDocumentAnnotation(session.organizationId, doc.id, annotationId)
  if (!record) throw new NotFoundError()
  const photos = await sitePhotosOfMarks(session, doc, [record.id]).catch(() => new Map<string, MarkSitePhotoView[]>())
  const holder = holderOf({ ...record, sitePhotos: photos.get(record.id) })
  if (!holder || holder === session.userId) throw new ConflictError('Nobody else has this item to move.')
  if (isGuestId(holder)) throw new ConflictError('A guest of the review has no inbox to be reminded in. Write to them yourself.', { reason: 'holder-is-a-guest' })
  await onMarkNudged({
    organizationId: session.organizationId,
    documentId: doc.id,
    projectId: doc.projectId ?? null,
    annotationId: record.id,
    annotationNumber: record.number,
    actorUserId: session.userId,
    holder,
    dueOn: record.dueOn,
    markText: record.title ?? record.body,
  })
  return { reminded: holder }
}

export async function requireShareable(session: AuthorizedSession, doc: Document, sharedWith: readonly string[]): Promise<void> {
  const named = sharedWith.filter((id) => id !== SHARED_WITH_ALL)
  if (named.length === 0) return
  const review = await openReviewOf(session.organizationId, doc.id)
  const guests = new Set((review?.people ?? []).filter((person) => person.external).map((person) => person.personId))
  if (named.every((id) => guests.has(id))) return
  throw new UnprocessableError('An item is shared only with guests of this review.', { field: 'sharedWith', reason: 'not-a-guest' })
}
