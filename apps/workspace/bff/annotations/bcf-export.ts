import 'server-only'
import { z } from 'zod'
import { captureServer } from '@/lib/analytics/posthog-server'
import { recordAuditEvent } from '@/lib/audit/service'
import type { AuthorizedSession } from '@/lib/auth/types'
import { writeBcf } from '@/lib/bcf/write'
import { BCF_WRITE_VERSIONS, type BcfDocument, type BcfTopic, type BcfViewpoint } from '@/lib/bcf/model'
import { findBimModelByDocument } from '@/lib/bim/model-queries'
import type { AnnotationViewpointRow } from '@/lib/db/schema/annotation-viewpoints'
import { getAccessibleDocument } from '@/lib/documents/access'
import { internalRead } from '@/lib/documents/document-reader'
import { documentDisplayName } from '@/lib/documents/display-name'
import { findProjectInOrg } from '@/lib/projects/repository'
import { loadOrganizationDirectory } from '@/lib/sharing/directory'
import { fileSlug } from '@/lib/text/latinize'
import { UnprocessableError } from '@/lib/api/errors'
import { OUR_TOPIC_STATUSES, OUR_TOPIC_TYPES } from './bcf-map'
import { topicOf } from './bcf-round-trip'
import { listDocumentAnnotations } from './repository'
import { snapshotBytes } from './viewpoint-service'
import { viewpointsOf } from './viewpoint-repository'
import { viewpointViewOf } from './viewpoint-view'
import { framedView, modelSourceOf } from './view-place'
import type { ModelSourceRef } from '@/lib/bim/model-bounds'

export const BCF_EXPORT_SCOPES = ['open', 'all'] as const

export const bcfExportQuerySchema = z
  .object({
    version: z
      .enum(BCF_WRITE_VERSIONS)
      .default('2.1')
      .describe('2.1 is read by most tools; 3.0 by the newer ones. Every view carries its camera in both.'),
    scope: z.enum(BCF_EXPORT_SCOPES).default('open').describe('open: the open marks; all: resolved and dismissed too.'),
  })
  .strict()
export type BcfExportQuery = z.output<typeof bcfExportQuerySchema>

export interface BcfExportFile {
  filename: string
  bytes: Uint8Array
  topics: number
}

/** A view stored before the server framed views gets its camera here, the same one the backfill writes; one on a model without shapes stays out. */
async function viewpointOf(row: AnnotationViewpointRow, source: ModelSourceRef): Promise<BcfViewpoint | null> {
  const stored = viewpointViewOf(row)
  const view = await framedView(source, { camera: stored.camera, clippingPlanes: stored.clippingPlanes, components: stored.components, pin: stored.pin })
  if (!view) return null
  const bytes = row.snapshotType ? await snapshotBytes(row).catch(() => null) : null
  return {
    guid: row.sourceGuid ?? row.id,
    view,
    snapshot: bytes && row.snapshotType ? { contentType: row.snapshotType, bytes } : null,
  }
}

export async function exportAnnotationsBcf(
  session: AuthorizedSession,
  documentId: string,
  query: BcfExportQuery,
  request?: Request
): Promise<BcfExportFile> {
  const doc = await getAccessibleDocument(session, documentId, 'read')
  const model = await findBimModelByDocument(doc.id, session.organizationId, internalRead('reloaded'))
  if (!model) throw new UnprocessableError('Only a building model has annotations to send as BCF.', { reason: 'not-a-model' })
  const [records, people, project] = await Promise.all([
    listDocumentAnnotations(session.organizationId, doc.id),
    loadOrganizationDirectory(session.organizationId),
    doc.projectId ? findProjectInOrg(doc.projectId, session.organizationId) : Promise.resolve(null),
  ])
  const marks = records.filter(
    (mark) => mark.anchor === 'view' && mark.status !== 'proposed' && (query.scope === 'all' || mark.status === 'open')
  )
  const root = model.summary?.spatial
  const file = {
    ifcProject: root?.ifcType === 'IfcProject' ? root.globalId : null,
    filename: documentDisplayName(doc),
    date: model.updatedAt,
  }
  const source = modelSourceOf(session, doc, model.id)
  let snapshots = 0
  const topics: BcfTopic[] = []
  for (const mark of marks) {
    const rows = (await viewpointsOf(session.organizationId, mark.id)).reverse()
    const viewpoints = (await Promise.all(rows.map((row) => viewpointOf(row, source)))).filter((viewpoint) => viewpoint !== null)
    snapshots += viewpoints.filter((viewpoint) => viewpoint.snapshot).length
    topics.push(topicOf(mark, viewpoints, people, file))
  }
  const users = [...new Set(topics.flatMap((topic) => [topic.assignedTo, topic.creationAuthor]).filter((value): value is string => Boolean(value)))]
  const document: BcfDocument = {
    projectId: doc.projectId ?? null,
    projectName: project?.name ?? null,
    topics,
    extensions: { topicTypes: OUR_TOPIC_TYPES, topicStatuses: OUR_TOPIC_STATUSES, priorities: [], topicLabels: [], stages: [], users },
  }
  const bytes = writeBcf(document, query.version)

  await recordAuditEvent({
    organizationId: session.organizationId,
    actor: { userId: session.userId, email: session.email },
    action: 'document.annotations.bcf_exported',
    targetType: 'document',
    targetId: doc.id,
    metadata: { version: query.version, scope: query.scope, topicCount: topics.length, snapshotCount: snapshots },
    request,
  })
  captureServer({
    event: 'annotations_bcf_exported',
    distinctId: session.userId,
    organizationId: session.organizationId,
    properties: { document_id: doc.id, version: query.version, scope: query.scope, topics: topics.length, snapshots },
  })

  const stem = fileSlug(documentDisplayName(doc).replace(/\.ifc$/i, ''), { lowercase: false }) || 'model'
  const day = new Date().toISOString().slice(0, 10)
  return { filename: `${stem}-annotations-${day}.bcfzip`, bytes, topics: topics.length }
}
