import { rememberInks } from '@/lib/person-inks/known'
import type { PersonInks } from '@/lib/person-inks/wire'
import { ROOM_PEER_HEADER } from './peer-header'
import { annotationRecheckResponseSchema, type AnnotationRecheckResponse } from './recheck-wire'
import { sitePhotoCheckSchema, type SitePhotoCheck, type SitePhotoDecision } from './site-photo-wire'
import {
  projectMarksHref,
  projectMarksResponseSchema,
  type ProjectMarksFilters,
  type ProjectMarksResponse,
} from './project-types'
import {
  annotationListResponseSchema,
  annotationResponseSchema,
  documentThreadResponseSchema,
  replyResponseSchema,
  type AnnotationListResponse,
  type AnnotationResponse,
  type AnnotationView,
  type CreateAnnotationRequest,
  type CreateReplyRequest,
  type ReplyResponse,
  type UpdateAnnotationRequest,
  type UpdateReplyRequest,
} from './types'
import { annotationBatchResponseSchema, type CreateAnnotationBatchRequest } from './batch-wire'
import type { NotRaisedView, SetAsideRequest } from './set-aside-wire'

export interface AnnotationBatchResponse {
  annotations: AnnotationView[]
  notRaised: NotRaisedView[]
}

export type AnnotationFetch = (path: string, init?: RequestInit) => Promise<Response>

const defaultFetch: AnnotationFetch = (path, init) => fetch(path, init)

export class AnnotationRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly reason: string | null = null,
    readonly details: Readonly<Record<string, unknown>> | null = null
  ) {
    super(message)
    this.name = 'AnnotationRequestError'
  }
}

export async function request<T>(
  run: AnnotationFetch,
  path: string,
  init: RequestInit,
  parse: (value: unknown) => T
): Promise<T> {
  const response = await run(path, init)
  const body: unknown = response.status === 204 ? null : await response.json().catch(() => null)
  if (!response.ok) {
    const error = (body ?? {}) as { error?: string; code?: string; details?: Record<string, unknown> }
    const details = error.details && typeof error.details === 'object' ? error.details : null
    const reason = typeof details?.reason === 'string' ? details.reason : null
    throw new AnnotationRequestError(
      response.status,
      error.code ?? 'UNKNOWN',
      error.error ?? `Request failed with ${response.status}`,
      reason,
      details
    )
  }
  return parse(body)
}

export interface WriteOptions {
  peerId?: string | null
  run?: AnnotationFetch
}

export const json = (method: string, payload: unknown, peerId?: string | null): RequestInit => ({
  method,
  headers: { 'content-type': 'application/json', ...(peerId ? { [ROOM_PEER_HEADER]: peerId } : {}) },
  body: JSON.stringify(payload),
})

const documentPath = (documentId: string) => `/api/documents/${encodeURIComponent(documentId)}`
export const annotationsPath = (documentId: string) => `${documentPath(documentId)}/annotations`
const annotationPath = (documentId: string, annotationId: string) =>
  `${annotationsPath(documentId)}/${encodeURIComponent(annotationId)}`

const inked = <T extends { inks?: PersonInks }>(view: T): T => {
  rememberInks(view.inks)
  return view
}

const one = (value: unknown) => inked(annotationResponseSchema.parse(value).annotation)

export function listAnnotations(
  documentId: string,
  run: AnnotationFetch = defaultFetch
): Promise<AnnotationListResponse> {
  return request(run, annotationsPath(documentId), { method: 'GET' }, (value) => {
    const list = annotationListResponseSchema.parse(value)
    list.annotations.forEach(inked)
    return list
  })
}

export function getAnnotation(
  documentId: string,
  annotationId: string,
  run: AnnotationFetch = defaultFetch
): Promise<AnnotationView> {
  return request(run, annotationPath(documentId, annotationId), { method: 'GET' }, one)
}

export function createAnnotation(
  documentId: string,
  input: CreateAnnotationRequest,
  { peerId, run = defaultFetch }: WriteOptions = {}
): Promise<AnnotationView> {
  return request(run, annotationsPath(documentId), json('POST', input, peerId), one)
}

export function recheckMarks(
  newerId: string,
  olderId: string,
  run: AnnotationFetch = defaultFetch
): Promise<AnnotationRecheckResponse> {
  return request(run, `${annotationsPath(newerId)}/recheck`, json('POST', { older: olderId }), (value) =>
    annotationRecheckResponseSchema.parse(value)
  )
}

const sitePhotoCheckPath = (photoId: string) => `${documentPath(photoId)}/site-photo-check`

export function readSitePhotoCheck(photoId: string, run: AnnotationFetch = defaultFetch): Promise<SitePhotoCheck> {
  return request(run, sitePhotoCheckPath(photoId), { method: 'GET' }, (value) => sitePhotoCheckSchema.parse(value))
}

export function checkSitePhoto(photoId: string, run: AnnotationFetch = defaultFetch): Promise<SitePhotoCheck> {
  return request(run, sitePhotoCheckPath(photoId), json('POST', {}), (value) => sitePhotoCheckSchema.parse(value))
}

export function decideSitePhotoProposal(
  photoId: string,
  annotationId: string,
  decision: SitePhotoDecision,
  { peerId, run = defaultFetch }: WriteOptions = {}
): Promise<AnnotationView> {
  return request(run, `${sitePhotoCheckPath(photoId)}/${encodeURIComponent(annotationId)}`, json('POST', { decision }, peerId), one)
}

export const annotationBatchPath = (documentId: string) => `${annotationsPath(documentId)}/batch`

export function createAnnotationBatch(
  documentId: string,
  input: CreateAnnotationBatchRequest,
  { peerId, run = defaultFetch }: WriteOptions = {}
): Promise<AnnotationBatchResponse> {
  return request(run, annotationBatchPath(documentId), json('POST', input, peerId), (value) => {
    const parsed = annotationBatchResponseSchema.parse(value)
    return { annotations: parsed.annotations.map(inked), notRaised: parsed.notRaised ?? [] }
  })
}

const setAsidePath = (documentId: string, annotationId: string) =>
  `${annotationsPath(documentId)}/${encodeURIComponent(annotationId)}/set-aside`

export function setFindingAside(
  documentId: string,
  annotationId: string,
  input: SetAsideRequest,
  { peerId, run = defaultFetch }: WriteOptions = {}
): Promise<AnnotationView> {
  return request(run, setAsidePath(documentId, annotationId), json('POST', input, peerId), one)
}

export function undoFindingSetAside(
  documentId: string,
  annotationId: string,
  { peerId, run = defaultFetch }: WriteOptions = {}
): Promise<AnnotationView> {
  return request(run, setAsidePath(documentId, annotationId), json('DELETE', {}, peerId), one)
}

export function updateAnnotation(
  documentId: string,
  annotationId: string,
  input: UpdateAnnotationRequest,
  { peerId, run = defaultFetch }: WriteOptions = {}
): Promise<AnnotationView> {
  return updateAnnotationWithWake(documentId, annotationId, input, { peerId, run }).then(({ annotation }) => annotation)
}

export function updateAnnotationWithWake(
  documentId: string,
  annotationId: string,
  input: UpdateAnnotationRequest,
  { peerId, run = defaultFetch }: WriteOptions = {}
): Promise<AnnotationResponse> {
  return request(run, annotationPath(documentId, annotationId), json('PATCH', input, peerId), (value) => {
    const parsed = annotationResponseSchema.parse(value)
    inked(parsed.annotation)
    return parsed
  })
}

export function replyToAnnotation(
  documentId: string,
  annotationId: string,
  input: CreateReplyRequest,
  { peerId, run = defaultFetch }: WriteOptions = {}
): Promise<ReplyResponse> {
  return request(run, `${annotationPath(documentId, annotationId)}/replies`, json('POST', input, peerId), (value) => {
    const parsed = replyResponseSchema.parse(value)
    inked(parsed.annotation)
    return parsed
  })
}

const replyPath = (documentId: string, annotationId: string, replyId: string) =>
  `${annotationPath(documentId, annotationId)}/replies/${encodeURIComponent(replyId)}`

export function editReply(
  documentId: string,
  annotationId: string,
  replyId: string,
  input: UpdateReplyRequest,
  { peerId, run = defaultFetch }: WriteOptions = {}
): Promise<AnnotationView> {
  return request(run, replyPath(documentId, annotationId, replyId), json('PATCH', input, peerId), one)
}

export function deleteReply(
  documentId: string,
  annotationId: string,
  replyId: string,
  { peerId, run = defaultFetch }: WriteOptions = {}
): Promise<void> {
  return request(
    run,
    replyPath(documentId, annotationId, replyId),
    { method: 'DELETE', headers: peerId ? { [ROOM_PEER_HEADER]: peerId } : {} },
    () => undefined
  )
}

export function documentThread(
  documentId: string,
  { title, run = defaultFetch }: { title?: string; run?: AnnotationFetch } = {}
): Promise<string> {
  return request(
    run,
    `${documentPath(documentId)}/thread`,
    json('POST', title ? { title } : {}),
    (value) => documentThreadResponseSchema.parse(value).conversationId
  )
}

export function deleteAnnotation(
  documentId: string,
  annotationId: string,
  { peerId, run = defaultFetch }: WriteOptions = {}
): Promise<void> {
  return request(
    run,
    annotationPath(documentId, annotationId),
    { method: 'DELETE', headers: peerId ? { [ROOM_PEER_HEADER]: peerId } : {} },
    () => undefined
  )
}

export function listProjectAnnotations(
  projectId: string,
  filters: ProjectMarksFilters = {},
  { limit, cursor, run = defaultFetch }: { limit?: number; cursor?: string | null; run?: AnnotationFetch } = {}
): Promise<ProjectMarksResponse> {
  return request(run, projectMarksHref(projectId, filters, { limit, cursor }), { method: 'GET' }, (value) =>
    projectMarksResponseSchema.parse(value)
  )
}
