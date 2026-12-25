import 'server-only'
import { and, eq, inArray, isNull, lt, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { executeRows } from '@/lib/db/execute-rows'
import { bffJobQueue } from '@/lib/db/schema/bff-job-queue'
import { documentBinRuns, type DocumentBinRun } from '@/lib/db/schema/document-bin-runs'
import { documents } from '@/lib/db/schema/documents'
import { projectFolders } from '@/lib/db/schema/project-folders'
import { withTenant } from '@/lib/db/tenant-context'
import { shelvedDocumentColumns, type ShelvedDocument } from '@/lib/documents/shelved-document'
import { documentVisibleTo, memberReader } from '@/lib/documents/visibility'
import { DOCUMENT_BIN_RUN_LIFECYCLE, type DocumentBinRunStatus } from './types'

export interface BinCandidate extends ShelvedDocument {
  projectId: string | null
  ownerUserId: string | null
}

export async function findBinCandidates(
  organizationId: string,
  userId: string,
  ids: readonly string[]
): Promise<BinCandidate[]> {
  if (ids.length === 0) return []
  return withTenant({ organizationId }, () =>
    getDb()
      .select({ ...shelvedDocumentColumns, projectId: documents.projectId, ownerUserId: documents.ownerUserId })
      .from(documents)
      .where(
        and(
          eq(documents.organizationId, organizationId),
          inArray(documents.id, [...ids]),
          documentVisibleTo(memberReader(userId))
        )
      )
  )
}

export interface FolderCandidate {
  id: string
  scope: string
  projectId: string | null
  ownerUserId: string | null
  parentId: string | null
  path: string
}

export async function findFolderCandidates(organizationId: string, ids: readonly string[]): Promise<FolderCandidate[]> {
  if (ids.length === 0) return []
  return withTenant({ organizationId }, () =>
    getDb()
      .select({
        id: projectFolders.id,
        scope: projectFolders.scope,
        projectId: projectFolders.projectId,
        ownerUserId: projectFolders.ownerUserId,
        parentId: projectFolders.parentId,
        path: projectFolders.path,
      })
      .from(projectFolders)
      .where(
        and(eq(projectFolders.organizationId, organizationId), inArray(projectFolders.id, [...ids]), isNull(projectFolders.deletedAt))
      )
  )
}

export type NewDocumentBinRun = Pick<
  typeof documentBinRuns.$inferInsert,
  'organizationId' | 'scope' | 'projectId' | 'requestedBy' | 'status' | 'documentIds' | 'refusals' | 'jobId' | 'folderIds' | 'folderRefusals'
>

export type DocumentBinRunPatch = Partial<
  Pick<
    DocumentBinRun,
    | 'status'
    | 'cursor'
    | 'binnedIds'
    | 'refusals'
    | 'restoredIds'
    | 'restoreFailures'
    | 'purgeAfter'
    | 'jobId'
    | 'finishedAt'
    | 'binnedFolderIds'
    | 'folderRefusals'
    | 'restoredFolderIds'
    | 'folderRestoreFailures'
  >
>

export async function insertDocumentBinRun(run: NewDocumentBinRun): Promise<DocumentBinRun> {
  const [row] = await withTenant({ organizationId: run.organizationId }, () =>
    getDb().insert(documentBinRuns).values(run).returning()
  )
  return row
}

export async function findDocumentBinRun(organizationId: string, runId: string): Promise<DocumentBinRun | null> {
  const [row] = await withTenant({ organizationId }, () =>
    getDb()
      .select()
      .from(documentBinRuns)
      .where(and(eq(documentBinRuns.organizationId, organizationId), eq(documentBinRuns.id, runId)))
      .limit(1)
  )
  return row ?? null
}

export async function countPagesBinnedAlong(organizationId: string, documentIds: readonly string[]): Promise<number> {
  if (documentIds.length === 0) return 0
  const [row] = executeRows<{ pages: string | number }>(
    await withTenant({ organizationId }, () =>
      getDb().execute(sql`
        SELECT count(*) AS pages
        FROM deletion_queue q
        CROSS JOIN LATERAL jsonb_array_elements(coalesce(q.payload->'subpages'->'holders', '[]'::jsonb)) AS holder
        CROSS JOIN LATERAL jsonb_array_elements_text(holder->'documentIds') AS along(id)
        WHERE q.organization_id = ${organizationId}
          AND q.entity_type = 'folder'
          AND q.status = 'pending'
          AND q.payload->>'documentId' IN ${[...documentIds]}
          AND along.id NOT IN ${[...documentIds]}`)
    )
  )
  return Number(row?.pages ?? 0)
}

export async function updateDocumentBinRun(
  organizationId: string,
  runId: string,
  from: readonly DocumentBinRunStatus[],
  patch: DocumentBinRunPatch,
  expected: { cursor?: number } = {}
): Promise<DocumentBinRun | null> {
  const [row] = await withTenant({ organizationId }, () =>
    getDb()
      .update(documentBinRuns)
      .set({ ...patch, updatedAt: sql`now()` })
      .where(
        and(
          eq(documentBinRuns.organizationId, organizationId),
          eq(documentBinRuns.id, runId),
          inArray(documentBinRuns.status, [...from]),
          expected.cursor === undefined ? undefined : eq(documentBinRuns.cursor, expected.cursor)
        )
      )
      .returning()
  )
  return row ?? null
}

export const BIN_RUN_STALL_MS = 2 * 60 * 1000

export async function failStalledDocumentBinRun(organizationId: string, runId: string): Promise<DocumentBinRun | null> {
  const [row] = await withTenant({ organizationId }, () =>
    getDb()
      .update(documentBinRuns)
      .set({ status: 'failed', finishedAt: sql`now()`, updatedAt: sql`now()` })
      .where(
        and(
          eq(documentBinRuns.organizationId, organizationId),
          eq(documentBinRuns.id, runId),
          inArray(documentBinRuns.status, [...DOCUMENT_BIN_RUN_LIFECYCLE.sourcesOf('fail')]),
          lt(documentBinRuns.updatedAt, sql`now() - make_interval(secs => ${BIN_RUN_STALL_MS / 1000})`),
          sql`NOT EXISTS (
            SELECT 1 FROM ${bffJobQueue}
            WHERE ${bffJobQueue.jobId} = ${documentBinRuns.jobId}
              AND ${bffJobQueue.lane} = ${organizationId}
              AND ${bffJobQueue.status} IN ('queued', 'claimed')
          )`
        )
      )
      .returning()
  )
  return row ?? null
}
