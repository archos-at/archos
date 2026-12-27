import 'server-only'
import { onRoundAnswered } from '@/lib/drawing-reviews/review-notices'
import { z } from 'zod'
import { attachOwnDraftPhotos, requireOwnDraftPhotos } from '@/lib/annotation-photos/attach'
import { addGuestAnnotationPhoto, guestAnnotationPhotoResponse, removeGuestAnnotationPhoto, type PhotoGuest } from '@/lib/annotation-photos/service'
import type { AnnotationPhotoView, PhotoSize } from '@/lib/annotation-photos/wire'
import { ConflictError, ForbiddenError, NotFoundError, UnprocessableError } from '@/lib/api/errors'
import { directoryNames } from '@/lib/annotations/annotation-views'
import { isMeasureShape } from '@/lib/annotations/measure-shapes'
import {
  AnnotationLimitReachedError,
  ReplyLimitReachedError,
  findDocumentAnnotation,
  insertAnnotationReply,
  insertDocumentAnnotations,
  listDocumentAnnotations,
  updateDocumentAnnotation,
  type AnnotationChanges,
  type AnnotationRecord,
} from '@/lib/annotations/repository'
import type { AnnotationChange } from '@/lib/annotations/room-types'
import {
  CHANGE_GUARDS,
  annotationListResponseSchema,
  MAX_ANNOTATIONS_PER_DOCUMENT,
  MAX_REPLIES_PER_ANNOTATION,
  type AnnotationResponse,
  type CreateAnnotationRequest,
  type CreateReplyRequest,
  type ReplyResponse,
  type UpdateAnnotationRequest,
} from '@/lib/annotations/types'
import { documentTitle } from '@/lib/documents/display-name'
import { isPagePicture } from '@/lib/documents/preview-types'
import { streamPagesOf } from '@/lib/documents/document-delivery'
import { holderOf, raiserOf } from '@/lib/drawing-reviews/holder'
import {
  findReview,
  insertNotes,
  markSent,
  readPreviousVisit,
  recordResponse,
  recordVisit,
  type ReviewRecord,
} from '@/lib/drawing-reviews/repository'
import type {
  DocumentReviewResponse,
  NoteChangesRequest,
  NoteChangesResponse,
  ReviewResponseRequest,
  ReviewView,
} from '@/lib/drawing-reviews/wire'
import { publishToDocumentRoom } from '@/lib/realtime/document-channel'
import type { GuestContext } from './access'
import { guestItemView, guestItems, guestRoundView, guestSight, type GuestViewContext } from './visibility'
import type { GuestSessionView } from './wire'

async function viewContext(guest: GuestContext): Promise<GuestViewContext> {
  const directory = await directoryNames(guest.organizationId)
  const names = new Map([...directory, ...guest.review.people.map((person) => [person.personId, { name: person.name }] as const)])
  return { guestId: guest.guestId, document: guest.document, names }
}

function announce(guest: GuestContext, annotationIds: string[], change: AnnotationChange): void {
  void publishToDocumentRoom(guest.document.id, {
    kind: 'annotations.changed',
    annotationIds,
    change,
    actor: { peerId: null, userId: guest.guestId, name: guest.name, kind: 'person' },
  }).catch(() => undefined)
}

function requireOpenRound(guest: GuestContext): void {
  if (guest.review.closedAt) throw new ConflictError('This review is closed.')
}

const listOf = (guest: GuestContext) => listDocumentAnnotations(guest.organizationId, guest.document.id)

const ANNOTATION_ID = z.guid()

async function seenRecord(guest: GuestContext, annotationId: string): Promise<AnnotationRecord> {
  if (!ANNOTATION_ID.safeParse(annotationId).success) throw new NotFoundError()
  const record = await findDocumentAnnotation(guest.organizationId, guest.document.id, annotationId)
  if (!record || guestSight(record, guest.guestId) === null) throw new NotFoundError()
  return record
}

async function viewOf(guest: GuestContext, annotationId: string) {
  const [record, context] = await Promise.all([seenRecord(guest, annotationId), viewContext(guest)])
  const view = guestItemView(record, context)
  if (!view) throw new NotFoundError()
  return view
}

export function guestSession(guest: GuestContext): GuestSessionView {
  return {
    guest: { id: guest.guestId, name: guest.name, label: guest.label },
    document: { id: guest.document.id, name: documentTitle(guest.document), picture: isPagePicture(guest.document.contentType) },
    reviewOpen: guest.review.closedAt === null,
    expiresAt: guest.link.expiresAt.toISOString(),
  }
}

export async function listGuestItems(guest: GuestContext): Promise<z.input<typeof annotationListResponseSchema>> {
  const [records, context] = await Promise.all([listOf(guest), viewContext(guest)])
  return { annotations: guestItems(records, context), canAnnotate: guest.review.closedAt === null, canMeasure: false, canMention: false }
}

export async function readGuestItem(guest: GuestContext, annotationId: string): Promise<AnnotationResponse> {
  return { annotation: await viewOf(guest, annotationId) }
}

const photosOf = (guest: GuestContext): PhotoGuest => ({ doc: guest.document, guestId: guest.guestId })

const draftsOf = (guest: GuestContext) => ({
  organizationId: guest.organizationId,
  documentId: guest.document.id,
  addedBy: guest.guestId,
})

export function addGuestPhoto(guest: GuestContext, form: FormData): Promise<{ photo: AnnotationPhotoView }> {
  return addGuestAnnotationPhoto(photosOf(guest), form)
}

export function guestPhoto(guest: GuestContext, photoId: string, size: PhotoSize): Promise<Response> {
  return guestAnnotationPhotoResponse(photosOf(guest), photoId, size)
}

export async function removeGuestPhoto(guest: GuestContext, photoId: string): Promise<null> {
  const { annotationId } = await removeGuestAnnotationPhoto(photosOf(guest), photoId)
  if (annotationId) announce(guest, [annotationId], 'updated')
  return null
}

/** A guest's question or correction goes to whoever reviews for the office, else to who started the round. */
function officeReviewerOf(review: ReviewRecord): string {
  return review.people.find((person) => !person.external && person.role === 'reviews')?.personId ?? review.startedBy
}

export async function raiseGuestItem(guest: GuestContext, input: CreateAnnotationRequest & { points?: unknown }): Promise<AnnotationResponse> {
  requireOpenRound(guest)
  if (isMeasureShape(input.shape) || input.points) throw new ForbiddenError('A guest raises corrections, questions and notes.')
  const othersShared = (input.sharedWith ?? []).some((id) => id !== guest.guestId)
  const officeOnly = Boolean(input.assigneeUserId || input.dueOn || input.mentions?.length) || othersShared
  if (officeOnly) throw new ForbiddenError('A guest’s item goes to the office and is shared with them; nothing else.')
  const photoIds = await requireOwnDraftPhotos(draftsOf(guest), input.photoIds)
  const values = {
    organizationId: guest.organizationId,
    documentId: guest.document.id,
    versionId: guest.document.publishedVersionId ?? null,
    authorKind: 'person' as const,
    createdBy: guest.guestId,
    marks: [
      {
        page: input.page,
        shape: input.shape,
        x: input.x,
        y: input.y,
        w: input.w ?? null,
        h: input.h ?? null,
        kind: input.kind ?? 'defect',
        body: input.body,
        basis: null,
        assigneeUserId: officeReviewerOf(guest.review),
        dueOn: null,
        title: input.title ?? null,
        sharedWith: [guest.guestId],
      },
    ],
  }
  const [row] = await insertDocumentAnnotations(values, (tx, [created]) =>
    attachOwnDraftPhotos(tx, { ...draftsOf(guest), photoIds, annotationId: created.id, replyId: null })
  ).catch((error: unknown) => {
    if (error instanceof AnnotationLimitReachedError) {
      throw new UnprocessableError(`A document carries at most ${MAX_ANNOTATIONS_PER_DOCUMENT} items.`)
    }
    throw error
  })
  if (!row) throw new ConflictError('The item was not saved.')
  announce(guest, [row.id], 'created')
  return { annotation: await viewOf(guest, row.id) }
}

type GuestUpdate =
  | { act: 'done'; how: 'changed' | 'no_change' | null; in: string | null }
  | { act: 'take-back' }
  | { act: 'confirm' }

/** A guest moves an item three ways: marks done what waits on them, takes back a done, confirms what came back to them. */
export function guestUpdateOf(input: UpdateAnnotationRequest): GuestUpdate {
  const { expectedStatus: _, ...changes } = input
  const given = Object.entries(changes).filter(([, value]) => value !== undefined)
  const [only] = given
  if (given.length === 1 && only?.[0] === 'done') {
    return input.done ? { act: 'done', how: input.done.how, in: input.done.in ?? null } : { act: 'take-back' }
  }
  if (given.length === 1 && only?.[0] === 'status' && input.status === 'resolved') return { act: 'confirm' }
  throw new ForbiddenError('A guest marks done, sends back or confirms; nothing else.')
}

const UNDONE = { doneBy: null, doneAt: null, doneHow: null, doneIn: null, sentAt: null } as const

function changesFor(update: GuestUpdate, record: AnnotationRecord, guestId: string, now: Date): AnnotationChanges {
  const holds = holderOf(record) === guestId
  const raised = raiserOf(record) === guestId
  switch (update.act) {
    case 'done':
      if (!holds || record.kind === 'change' || record.kind === 'question') throw new ForbiddenError('This item does not wait on you.')
      return { done: { doneBy: guestId, doneAt: now, doneHow: update.how, doneIn: update.in, sentAt: null } }
    case 'take-back': {
      const sendsBack = raised && record.sentAt !== null
      const undoes = record.doneBy === guestId && record.sentAt === null
      if (!sendsBack && !undoes) throw new ForbiddenError('This item does not wait on you.')
      return { done: UNDONE }
    }
    case 'confirm':
      if (!raised || record.sentAt === null) throw new ForbiddenError('Only who raised an item confirms it, once it is back.')
      return { transition: { status: 'resolved', closedBy: guestId, closedAt: now } }
  }
}

export async function updateGuestItem(guest: GuestContext, annotationId: string, input: UpdateAnnotationRequest): Promise<AnnotationResponse> {
  requireOpenRound(guest)
  const update = guestUpdateOf(input)
  const record = await seenRecord(guest, annotationId)
  if (guestSight(record, guest.guestId) !== 'item' || record.status !== 'open') throw new ForbiddenError('This item does not wait on you.')
  const now = new Date()
  const row = await updateDocumentAnnotation(guest.organizationId, guest.document.id, record.id, 'open', changesFor(update, record, guest.guestId, now))
  if (!row) throw new ConflictError('The item changed in the meantime.')
  const raiser = raiserOf(record)
  if (update.act === 'done' && raiser) await markSent(guest.organizationId, guest.document.id, guest.guestId, raiser, now)
  announce(guest, [record.id], 'updated')
  return { annotation: await viewOf(guest, record.id) }
}

const REPLY_FIELDS: ReadonlySet<string> = new Set(['body', 'photoIds'] satisfies (keyof CreateReplyRequest)[])

const wordsAndPhotosOnly = (input: CreateReplyRequest): boolean =>
  Object.entries(input).every(([key, value]) => REPLY_FIELDS.has(key) || !value || (Array.isArray(value) && value.length === 0))

export async function replyAsGuest(guest: GuestContext, annotationId: string, input: CreateReplyRequest): Promise<ReplyResponse> {
  requireOpenRound(guest)
  if (!wordsAndPhotosOnly(input)) throw new ForbiddenError('A guest replies in words and photos only.')
  const record = await seenRecord(guest, annotationId)
  if (guestSight(record, guest.guestId) !== 'item') throw new ForbiddenError('A guest replies on what is shared with them.')
  const photoIds = await requireOwnDraftPhotos(draftsOf(guest), input.photoIds)
  const values = {
    organizationId: guest.organizationId,
    annotationId: record.id,
    authorKind: 'person' as const,
    body: input.body,
    createdBy: guest.guestId,
  }
  const reply = await insertAnnotationReply(values, (tx, written) =>
    attachOwnDraftPhotos(tx, { ...draftsOf(guest), photoIds, annotationId: record.id, replyId: written.id })
  ).catch((error: unknown) => {
    if (error instanceof ReplyLimitReachedError) {
      throw new UnprocessableError(`A thread carries at most ${MAX_REPLIES_PER_ANNOTATION} replies.`)
    }
    throw error
  })
  announce(guest, [record.id], 'updated')
  return { annotation: await viewOf(guest, record.id), replyId: reply.id, wake: 'none' }
}

const GUARDED: ReadonlySet<string> = new Set(CHANGE_GUARDS)

export async function noteAsGuest(guest: GuestContext, input: NoteChangesRequest): Promise<NoteChangesResponse> {
  requireOpenRound(guest)
  const asked = new Set(input.annotationIds)
  const changes = (await listOf(guest)).filter(
    (record) => asked.has(record.id) && record.kind === 'change' && guestSight(record, guest.guestId) !== null
  )
  const needsALook = input.bulk ? changes.filter((record) => record.change?.guard && GUARDED.has(record.change.guard)) : []
  const noting = changes.filter((record) => !needsALook.includes(record)).map((record) => record.id)
  const { noted } = await insertNotes(guest.organizationId, guest.document.id, guest.guestId, noting, new Date())
  if (noted.length > 0) announce(guest, noted, 'updated')
  return { noted, needsALook: needsALook.map((record) => record.id), bulkNote: null }
}

async function roundView(guest: GuestContext): Promise<ReviewView> {
  const [review, records] = await Promise.all([findReview(guest.organizationId, guest.document.id), listOf(guest)])
  if (!review) throw new NotFoundError()
  return guestRoundView(review, guest.guestId, records)
}

export async function readGuestRound(guest: GuestContext): Promise<DocumentReviewResponse> {
  const [review, previous] = await Promise.all([
    roundView(guest),
    readPreviousVisit(guest.organizationId, guest.document.id, guest.guestId),
  ])
  return { review, previousVisitAt: previous ? previous.toISOString() : null }
}

export async function respondAsGuest(guest: GuestContext, input: ReviewResponseRequest): Promise<{ review: ReviewView }> {
  requireOpenRound(guest)
  const ok = await recordResponse({
    organizationId: guest.organizationId,
    reviewId: guest.review.id,
    personId: guest.guestId,
    response: input.response,
    note: input.note ?? null,
    at: new Date(),
  })
  if (!ok) throw new ForbiddenError('Only who owes a response to this revision gives one.')
  announce(guest, [], 'updated')
  const round = await findReview(guest.organizationId, guest.document.id)
  if (round) await onRoundAnswered(guest.document, round, guest.guestId)
  return { review: await roundView(guest) }
}

export async function visitAsGuest(guest: GuestContext): Promise<{ previousVisitAt: string | null }> {
  const previous = await recordVisit(guest.organizationId, guest.document.id, guest.guestId, new Date())
  return { previousVisitAt: previous ? previous.toISOString() : null }
}

export function guestFile(guest: GuestContext): Promise<Response> {
  return streamPagesOf(guest.document, async () => undefined)
}
