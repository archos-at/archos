import { rememberInks } from '@/lib/person-inks/known'
import { createAnnotation, json, request, type AnnotationFetch, type WriteOptions } from './client'
import {
  answerAnnotationDraftSchema,
  type AnswerAnnotationDraftView,
  type AnswerAnnotationSent,
} from './answer-annotation-wire'
import { annotationResponseSchema, type AnnotationView, type CreateAnnotationRequest } from './types'

export interface AnswerDraftSource {
  conversationId: string
  messageId: string
  versionId: string | null
}

const answerPath = ({ conversationId, messageId }: Pick<AnswerDraftSource, 'conversationId' | 'messageId'>) =>
  `/api/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/annotation`

const defaultFetch: AnnotationFetch = (path, init) => fetch(path, init)

export function readAnswerAnnotationDraft(
  source: Pick<AnswerDraftSource, 'conversationId' | 'messageId'>,
  documentId: string,
  run: AnnotationFetch = defaultFetch
): Promise<AnswerAnnotationDraftView> {
  const path = `${answerPath(source)}?documentId=${encodeURIComponent(documentId)}`
  return request(run, path, { method: 'GET' }, (value) => answerAnnotationDraftSchema.parse(value).draft)
}

function answerRequestOf(documentId: string, versionId: string | null, mark: CreateAnnotationRequest): AnswerAnnotationSent {
  const { page, shape, x, y, w = null, h = null, passage, kind, body, mentions, title, assigneeUserId, dueOn, photoIds, sharedWith } = mark
  if (shape !== 'point' && shape !== 'region') throw new Error(`An answer is set as a point or a region, not a ${shape}.`)
  if (sharedWith && sharedWith.length > 0) throw new Error('An answer is set for everyone who may open the document; it shares with no one apart.')
  return {
    documentId,
    ...(versionId ? { versionId } : {}),
    body,
    ...(passage ? { passage } : { place: { page, shape, x, y, w, h } }),
    kind,
    ...(mentions && mentions.length > 0 ? { mentions } : {}),
    ...(title ? { title } : {}),
    ...(assigneeUserId ? { assigneeUserId } : {}),
    ...(dueOn ? { dueOn } : {}),
    ...(photoIds && photoIds.length > 0 ? { photoIds } : {}),
  }
}

export async function createDraftedAnnotation(
  documentId: string,
  { answer, ...mark }: CreateAnnotationRequest & { answer?: AnswerDraftSource },
  options: WriteOptions = {}
): Promise<AnnotationView> {
  if (!answer) return createAnnotation(documentId, mark, options)
  const { peerId, run = defaultFetch } = options
  const payload = answerRequestOf(documentId, answer.versionId, mark)
  return request(run, answerPath(answer), json('POST', payload, peerId), (value) => {
    const { annotation } = annotationResponseSchema.parse(value)
    rememberInks(annotation.inks)
    return annotation
  })
}
