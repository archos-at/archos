import 'server-only'
import { UnprocessableError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { FeatureDisabledError } from '@/lib/authz/feature-disabled-error'
import { FEATURE_FLAGS, isDrawingMeasureEnabled } from '@/lib/authz/feature-flags'
import type { Document } from '@/lib/db/schema/documents'
import { getAccessibleDocument } from '@/lib/documents/access'
import { askTapeEngine } from './engine'
import { hasPages } from '@/lib/documents/file-surface'
import { measureRequestSchema, measureResponseSchema, type MeasureRequest, type MeasureResponse } from './wire'

const BACKEND_TAPE_PATH = '/v1/internal/drawing-tape'

export async function measureOnReadDocument(
  session: AuthorizedSession,
  document: Document,
  request: MeasureRequest
): Promise<MeasureResponse> {
  if (!isDrawingMeasureEnabled(session)) throw new FeatureDisabledError(FEATURE_FLAGS.drawingMeasure)
  if (!hasPages(document)) {
    throw new UnprocessableError('Only a file with pages is measured.', { field: 'document', reason: 'no-pages' })
  }
  const answer = await askTapeEngine(
    session,
    document,
    BACKEND_TAPE_PATH,
    { page: request.page, operation: request.operation, points: request.points ?? [], ...(request.what ? { what: request.what } : {}) },
    measureResponseSchema
  )
  if ('rooms' in answer) return { rooms: { ...answer.rooms, versionId: document.publishedVersionId ?? null } }
  return answer
}

export async function measureOnDocument(
  session: AuthorizedSession,
  documentId: string,
  input: MeasureRequest
): Promise<MeasureResponse> {
  const request = measureRequestSchema.parse(input)
  if (!isDrawingMeasureEnabled(session)) throw new FeatureDisabledError(FEATURE_FLAGS.drawingMeasure)
  const document = await getAccessibleDocument(session, documentId, 'read')
  return measureOnReadDocument(session, document, request)
}
