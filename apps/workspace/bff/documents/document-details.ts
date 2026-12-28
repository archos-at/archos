import 'server-only'
import { agentHostFetch } from '@/lib/agent-host-fetch'
import { getBackendUrl } from '@/lib/backend-proxy'
import { internalServiceHeaders } from '@/lib/internal-auth'
import { NotFoundError, UpstreamError } from '@/lib/api/errors'
import { normalizeDrawingStructured, type DrawingStructured } from './drawing-structured'
import type { AuthorizedSession } from '@/lib/auth/types'
import { withModelFacts } from './model-facts'
import { reconcileDocumentStatuses } from './reconcile-status'
import { loadShownRevisionLinks } from './shown-revision-links'
import { withComparedChange, type ComparedChange } from './revision-links'
import { comparedRevision, type ComparedRevision } from '@/lib/drawing-reviews/changes-service'
import { differencesOf } from '@/lib/drawing-reviews/current-comparisons'
import { collectionFileRef, collectionFileUrl } from './collection-file-ref'
import { getAccessibleDocument } from './access'
import { hasPassedScreening } from './document-reader'
import { maySeeHeld, shelfReaderFor } from '@/lib/upload-screening/quarantine-reviewers'
import { quarantineVerdictOf } from '@/lib/upload-screening/quarantine'
import { findOpenVersion, latestRoundOf, listDocumentVersionSummaries } from './version-repository'
import { versionStanding } from './version-standing'
import { listIssuedRevisionStates } from './sheet-revisions-repository'
import { currentRevisionOf } from './sheet-revision-facts'
import { withMappedDrawings } from './dossier'
import { arrivedNameIndexOf } from './arrived-name-index'
import { withIndexInName } from './index-in-name'
import { countDrawingPages } from '@/lib/sheets/service'
import { serverOriginOf } from '@/lib/file-server/server-origin'

const VISUAL_DETAILS_TIMEOUT_MS = 10_000

export interface DocumentVisualDetail {
  page: number
  contentType: string
  drawingType: string
  scale: string
  text: string
  segment: number
  segmentCount: number
  structured: DrawingStructured | null
}

export async function getDocumentVisualDetails(
  session: AuthorizedSession,
  documentId: string
): Promise<{ id: string; details: DocumentVisualDetail[] }> {
  const doc = await getAccessibleDocument(session, documentId, 'read')

  const ref = collectionFileRef(doc)
  if (!ref) return { id: doc.id, details: [] }

  let res: Response
  try {
    res = await agentHostFetch(collectionFileUrl(getBackendUrl(), ref, '/visual-details'), {
      headers: { ...internalServiceHeaders(getBackendUrl()), 'x-organization-id': session.organizationId },
      signal: AbortSignal.timeout(VISUAL_DETAILS_TIMEOUT_MS),
    })
  } catch {
    throw new UpstreamError('Could not reach the document service')
  }
  if (!res.ok) throw new UpstreamError(`The document service answered ${res.status} for the described pages`)

  const body = await res.json().catch(() => null)
  if (!Array.isArray(body?.details)) throw new UpstreamError('The document service answered the described pages in a form that could not be read')
  const details: DocumentVisualDetail[] = body.details.map((d: Record<string, unknown>) => ({
    page: typeof d.page === 'number' ? d.page : 0,
    contentType: typeof d.content_type === 'string' ? d.content_type : 'drawing',
    drawingType: typeof d.drawing_type === 'string' ? d.drawing_type : '',
    scale: typeof d.scale === 'string' ? d.scale : '',
    text: typeof d.text === 'string' ? d.text : '',
    segment: typeof d.segment === 'number' ? d.segment : 0,
    segmentCount: typeof d.segment_count === 'number' ? d.segment_count : 1,
    structured: normalizeDrawingStructured(d.structured),
  }))
  return { id: doc.id, details }
}

function comparedChange(compared: ComparedRevision): ComparedChange | null {
  const [first] = compared.current
  if (!first) return null
  const aligned = compared.current.filter((row) => row.state === 'aligned')
  return {
    olderDocumentId: first.olderDocumentId,
    differences: differencesOf(aligned),
    lines: [...aligned.flatMap((row) => row.declared?.lines ?? []), ...compared.changes.map((change) => change.words)],
  }
}

export async function getDocumentStatus(session: AuthorizedSession, documentId: string) {
  const doc = await getAccessibleDocument(session, documentId)

  const [reconciled] = await withModelFacts(session.organizationId, await reconcileDocumentStatuses([doc], session.organizationId, 'read'))
  if (!hasPassedScreening(reconciled) && !(await maySeeHeld(session, reconciled))) throw new NotFoundError()
  const reader = await shelfReaderFor(session, reconciled)
  const [openVersion, [versionSummary], mappedDrawings, links, issued, compared, serverOrigin] = await Promise.all([
    findOpenVersion(reconciled.id, session.organizationId),
    listDocumentVersionSummaries([reconciled.id], session.organizationId),
    countDrawingPages(session.organizationId, reconciled.id, reader),
    loadShownRevisionLinks(session, [reconciled], reader),
    listIssuedRevisionStates(session.organizationId, reconciled.id),
    comparedRevision(session.organizationId, reconciled),
    serverOriginOf(session.organizationId, reconciled.id),
  ])
  const revision = withComparedChange(links.get(reconciled.id) ?? null, reconciled.id, comparedChange(compared))
  const openRound = openVersion ? await latestRoundOf(openVersion.id, session.organizationId) : null

  return {
    id: reconciled.id,
    status: reconciled.status,
    filename: reconciled.filename,
    displayName: reconciled.displayName,
    scope: reconciled.scope,
    fileSize: reconciled.fileSize,
    contentType: reconciled.contentType,
    contentHash: reconciled.contentHash,
    collectionName: reconciled.collectionName,
    errorMessage: reconciled.errorMessage,
    quarantine: quarantineVerdictOf(reconciled),
    createdAt: reconciled.createdAt,
    updatedAt: reconciled.updatedAt,
    summary: reconciled.summary,
    pageCount: reconciled.pageCount,
    chunkCount: reconciled.chunkCount,
    contentTypes: reconciled.contentTypes,
    tags: reconciled.tags,
    topics: reconciled.topics,
    capture: reconciled.capture,
    revisionFacts: withIndexInName({ ...reconciled, arrivedNameIndex: arrivedNameIndexOf(reconciled.metadata) }, mappedDrawings > 0),
    dossier: reconciled.dossier,
    docReferences: reconciled.docReferences,
    coverage: withMappedDrawings(reconciled.coverage ?? null, mappedDrawings),
    revision,
    comparison: {
      status: compared.status,
      changes: differencesOf(compared.current),
      askAgainInSeconds: compared.askAgainInSeconds,
    },
    inFlight: reconciled.inFlight ?? null,
    modelCopy: reconciled.modelCopy,
    authoredBy: reconciled.authoredBy,
    openVersion: openVersion ? { id: openVersion.id, state: versionStanding(openVersion, openRound) } : null,
    versionCount: versionSummary?.versionCount ?? null,
    currentRevisionId: currentRevisionOf(reconciled.publishedVersionId, issued)?.id ?? null,
    serverOrigin,
  }
}
