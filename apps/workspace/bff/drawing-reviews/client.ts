import { json, request, type AnnotationFetch, type WriteOptions } from '@/lib/annotations/client'
import { rememberInks } from '@/lib/person-inks/known'
import { z } from 'zod'
import {
  documentReviewResponseSchema,
  noteChangesResponseSchema,
  reviewViewSchema,
  type DocumentReviewResponse,
  type NoteChangesRequest,
  type NoteChangesResponse,
  type ReviewResponseRequest,
  type ReviewView,
  type StartReviewRequest,
  type UpdateReviewRequest,
} from './wire'
import {
  alignByPointsResponseSchema,
  compareAgainResponseSchema,
  revisionChangesResponseSchema,
  type AlignByPointsRequest,
  type AlignByPointsResponse,
  type CompareAgainResponse,
  type RevisionChangesResponse,
} from './changes-wire'

const defaultFetch: AnnotationFetch = (path, init) => fetch(path, init)
const reviewPath = (documentId: string) => `/api/documents/${encodeURIComponent(documentId)}/review`
const annotationsPath = (documentId: string) => `/api/documents/${encodeURIComponent(documentId)}/annotations`
const inked = <T extends ReviewView | null>(review: T): T => {
  rememberInks(review?.people.map((person) => [person.personId, person.ink] as const))
  return review
}
const oneReview = (value: unknown) => inked(z.object({ review: reviewViewSchema }).parse(value).review)

export const readReview = (documentId: string, run: AnnotationFetch = defaultFetch): Promise<DocumentReviewResponse> =>
  request(run, reviewPath(documentId), { method: 'GET' }, (value) => {
    const parsed = documentReviewResponseSchema.parse(value)
    inked(parsed.review)
    return parsed
  })

export const startReview = (documentId: string, input: StartReviewRequest, { peerId, run = defaultFetch }: WriteOptions = {}): Promise<ReviewView> =>
  request(run, reviewPath(documentId), json('POST', input, peerId), oneReview)

export const changeReview = (documentId: string, input: UpdateReviewRequest, { peerId, run = defaultFetch }: WriteOptions = {}): Promise<ReviewView> =>
  request(run, reviewPath(documentId), json('PATCH', input, peerId), oneReview)

export const respondToReview = (documentId: string, input: ReviewResponseRequest, { peerId, run = defaultFetch }: WriteOptions = {}): Promise<ReviewView> =>
  request(run, `${reviewPath(documentId)}/response`, json('POST', input, peerId), oneReview)

export const visitReview = (documentId: string, run: AnnotationFetch = defaultFetch): Promise<{ previousVisitAt: string | null }> =>
  request(run, `${reviewPath(documentId)}/visit`, json('POST', {}), (value) => z.object({ previousVisitAt: z.string().nullable() }).parse(value))

export const sendDone = (documentId: string, to: string, { peerId, run = defaultFetch }: WriteOptions = {}): Promise<{ sent: string[] }> =>
  request(run, `${annotationsPath(documentId)}/send`, json('POST', { to }, peerId), (value) => z.object({ sent: z.array(z.string()) }).parse(value))

export const noteChanges = (documentId: string, input: NoteChangesRequest, { peerId, run = defaultFetch }: WriteOptions = {}): Promise<NoteChangesResponse> =>
  request(run, `${annotationsPath(documentId)}/note`, json('POST', input, peerId), (value) => noteChangesResponseSchema.parse(value))

export const remindHolder = (documentId: string, annotationId: string, { peerId, run = defaultFetch }: WriteOptions = {}): Promise<{ reminded: string }> =>
  request(run, `${annotationsPath(documentId)}/${encodeURIComponent(annotationId)}/remind`, json('POST', {}, peerId), (value) =>
    z.object({ reminded: z.string() }).parse(value)
  )

export const readRevisionChanges = (documentId: string, run: AnnotationFetch = defaultFetch): Promise<RevisionChangesResponse> =>
  request(run, `${reviewPath(documentId)}/changes`, { method: 'GET' }, (value) => revisionChangesResponseSchema.parse(value))

export const compareAgain = (documentId: string, { peerId, run = defaultFetch }: WriteOptions = {}): Promise<CompareAgainResponse> =>
  request(run, `${reviewPath(documentId)}/changes/again`, json('POST', {}, peerId), (value) => compareAgainResponseSchema.parse(value))

export const alignByPoints = (documentId: string, input: AlignByPointsRequest, { peerId, run = defaultFetch }: WriteOptions = {}): Promise<AlignByPointsResponse> =>
  request(run, `${reviewPath(documentId)}/changes/align`, json('POST', input, peerId), (value) => alignByPointsResponseSchema.parse(value))
