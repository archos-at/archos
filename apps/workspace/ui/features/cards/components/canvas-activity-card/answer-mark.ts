import { AnnotationRequestError, updateAnnotation } from '@/lib/annotations/client'
import type { UpdateAnnotationRequest } from '@/lib/annotations/types'
import type { LiveMarks } from '../../hooks/use-canvas-document'

export type AnswerOutcome = 'done' | 'moved' | 'gone' | 'forbidden' | 'failed'

export const answerMark = (
  documentId: string,
  annotationId: string,
  status: 'open' | 'dismissed',
  live: LiveMarks
): Promise<AnswerOutcome> => updateMark(documentId, annotationId, { status, expectedStatus: 'proposed' }, live)

export async function updateMark(
  documentId: string,
  annotationId: string,
  request: UpdateAnnotationRequest,
  live: LiveMarks
): Promise<AnswerOutcome> {
  try {
    live.adopt(await updateAnnotation(documentId, annotationId, request))
    return 'done'
  } catch (failure) {
    if (!(failure instanceof AnnotationRequestError)) return 'failed'
    if (failure.status === 409) return 'moved'
    if (failure.status === 403) return 'forbidden'
    if (failure.status === 404) {
      live.forget(annotationId)
      return 'gone'
    }
    return 'failed'
  }
}
