import 'server-only'
import { and, eq, inArray, gt, isNotNull, lt, sql } from 'drizzle-orm'
import { isCoveredByActiveHold } from '@/lib/compliance/repository'
import { getDb } from '@/lib/db'
import { cadModels, cadPieces, cadStates } from '@/lib/db/schema/cad'
import { documentVersions } from '@/lib/db/schema/document-versions'
import { withPlatformAccess, withTenant } from '@/lib/db/tenant-context'
import { forgetBlobs } from '@/lib/files/blobs'
import { issuedMoments } from './issued-moments'
import { namedByNoState } from './state-repository'
import { currentAt, thinnedOut } from './thinning'

const PROJECTS_PER_PAGE = 200
const UNUSED_PIECE_MS = 24 * 3_600_000

/** What a person or the review of a file has tied to one version. Such a version is theirs, not one to thin out. */
export const TIED_TO_A_VERSION = [
  ['documents', 'published_version_id'],
  ['document_versions', 'base_version_id'],
  ['document_versions', 'restored_from_version_id'],
  ['document_version_reviews', 'version_id'],
  ['document_annotations', 'version_id'],
  ['annotation_viewpoints', 'version_id'],
  ['drawing_reviews', 'version_id'],
  ['drawing_calibrations', 'version_id'],
  ['plan_check_documents', 'version_id'],
  ['document_room_corrections', 'version_id'],
  ['inbound_mail_parts', 'document_version_id'],
  ['mail_thread_entries', 'first_version_id'],
  ['mail_thread_entry_attachments', 'document_version_id'],
] as const

type Project = Pick<typeof cadModels.$inferSelect, 'organizationId' | 'projectId'>

const projectsWithStates = (after: string | null): Promise<Project[]> =>
  withPlatformAccess('cad state sweep: lists the projects that hold states of a model; each is thinned inside its own organization', () =>
    getDb()
      .selectDistinct({ organizationId: cadPieces.organizationId, projectId: cadPieces.projectId })
      .from(cadPieces)
      .where(after ? gt(cadPieces.projectId, after) : undefined)
      .orderBy(cadPieces.projectId)
      .limit(PROJECTS_PER_PAGE)
  )

const untied = sql.join(
  TIED_TO_A_VERSION.map(([table, column]) => sql`NOT EXISTS (SELECT 1 FROM ${sql.identifier(table)} AS tied WHERE tied.${sql.identifier(column)} = ${documentVersions.id})`),
  sql` AND `
)

async function thinStates({ organizationId, projectId }: Project, now: Date): Promise<void> {
  const ofProject = and(eq(cadStates.organizationId, organizationId), eq(cadStates.projectId, projectId))
  const states = await getDb().select({ id: cadStates.id, modelId: cadStates.modelId, createdAt: cadStates.createdAt }).from(cadStates).where(and(ofProject, isNotNull(cadStates.versionId)))
  const ofModels = [...Map.groupBy(states, ({ modelId }) => modelId).values()]
  const thinned = ofModels.flatMap((ofOne) => thinnedOut(ofOne, now))
  if (thinned.length === 0) return
  const moments = await issuedMoments({ organizationId, projectId })
  const issued = new Set(ofModels.flatMap((ofOne) => [...currentAt(ofOne, moments)]))
  const old = thinned.filter((id) => !issued.has(id))
  if (old.length === 0) return
  const versions = await getDb()
    .select({ stateId: cadStates.id, versionId: documentVersions.id, documentId: documentVersions.documentId, fileId: documentVersions.fileId })
    .from(cadStates)
    .innerJoin(documentVersions, and(eq(documentVersions.id, cadStates.versionId), eq(documentVersions.organizationId, organizationId)))
    .where(and(ofProject, inArray(cadStates.id, old), eq(documentVersions.state, 'superseded'), untied))
  for (const { stateId, versionId, documentId, fileId } of versions) {
    if (await isCoveredByActiveHold(organizationId, 'document', documentId)) continue
    if (fileId && (await forgetBlobs(organizationId, [fileId])).length > 0) continue
    await getDb().transaction(async (tx) => {
      await tx.delete(cadStates).where(and(ofProject, eq(cadStates.id, stateId)))
      await tx.delete(documentVersions).where(and(eq(documentVersions.organizationId, organizationId), eq(documentVersions.id, versionId)))
    })
  }
}

const forgetUnusedPieces = ({ organizationId, projectId }: Project, now: Date): Promise<unknown> =>
  getDb()
    .delete(cadPieces)
    .where(
      and(
        eq(cadPieces.organizationId, organizationId),
        eq(cadPieces.projectId, projectId),
        lt(cadPieces.askedAt, new Date(now.getTime() - UNUSED_PIECE_MS)),
        namedByNoState(projectId)
      )
    )

export async function sweepCadStates(now: Date = new Date()): Promise<void> {
  const failed: unknown[] = []
  let page = await projectsWithStates(null)
  while (page.length > 0) {
    for (const project of page) {
      await withTenant({ organizationId: project.organizationId }, async () => {
        await thinStates(project, now)
        await forgetUnusedPieces(project, now)
      }).catch((error: unknown) => failed.push(error))
    }
    page = await projectsWithStates(page[page.length - 1].projectId)
  }
  if (failed.length > 0) throw failed[0]
}
