import 'server-only'
import { createHash } from 'node:crypto'
import { UnprocessableError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { FeatureDisabledError } from '@/lib/authz/feature-disabled-error'
import { FEATURE_FLAGS, isDrawingMeasureEnabled } from '@/lib/authz/feature-flags'
import type { Document } from '@/lib/db/schema/documents'
import { getAccessibleDocument } from '@/lib/documents/access'
import { listDrawingCalibrations } from '@/lib/drawing-calibrations/repository'
import { MAX_PAGE_CALIBRATIONS } from '@/lib/drawing-calibrations/wire'
import { toPageCalibration } from '@/lib/drawing-calibrations/page-read'
import { shelfReaderFor } from '@/lib/upload-screening/quarantine-reviewers'
import { askTapeEngine } from './engine'
import { snapTargetsResponseSchema } from './snap-wire'
import { hasPages } from '@/lib/documents/file-surface'

const BACKEND_SNAP_TARGETS_PATH = '/v1/internal/drawing-snap-targets'

async function pageTag(
  session: AuthorizedSession,
  document: Document,
  versionId: string,
  page: number
) {
  const rows = await listDrawingCalibrations(
    {
      organizationId: session.organizationId,
      documentId: document.id,
      versionId,
      page,
      status: 'active',
    },
    await shelfReaderFor(session, document),
    { limit: MAX_PAGE_CALIBRATIONS, offset: 0 }
  )
  const calibrations = rows.slice(0, MAX_PAGE_CALIBRATIONS).map(toPageCalibration)
  const digest = createHash('sha256')
    .update(JSON.stringify(calibrations))
    .digest('base64url')
    .slice(0, 16)
  return `"${versionId}.${page}.${digest}"`
}

export async function snapTargetsOfDocument(
  session: AuthorizedSession,
  documentId: string,
  page: number,
  ifNoneMatch: string | null
): Promise<Response> {
  if (!isDrawingMeasureEnabled(session))
    throw new FeatureDisabledError(FEATURE_FLAGS.drawingMeasure)
  const document = await getAccessibleDocument(session, documentId, 'read')
  const versionId = document.publishedVersionId
  if (!versionId || !hasPages(document)) {
    throw new UnprocessableError('Only a file with pages is measured.', {
      field: 'document',
      reason: 'no-pages',
    })
  }
  const tag = await pageTag(session, document, versionId, page)
  const cached = { 'Cache-Control': 'private, no-cache', ETag: tag }
  if (ifNoneMatch === tag) return new Response(null, { status: 304, headers: cached })
  const answer = await askTapeEngine(session, document, BACKEND_SNAP_TARGETS_PATH, { page }, snapTargetsResponseSchema)
  const headers = 'targets' in answer ? cached : { 'Cache-Control': 'no-store' }
  return Response.json(answer, { headers })
}
