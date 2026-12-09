import 'server-only'
import { and, eq, inArray, isNull, lt, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { bffJobQueue } from '@/lib/db/schema/bff-job-queue'
import { documentCopyRuns, type DocumentCopyRun } from '@/lib/db/schema/document-copy-runs'
import { documents } from '@/lib/db/schema/documents'
import { projectFolders } from '@/lib/db/schema/project-folders'
import { withTenant } from '@/lib/db/tenant-context'
import { shelfDocumentWhere, shelfFolderWhere, type DocumentShelf } from '@/lib/documents/shelf'
import { documentVisibleTo, memberReader } from '@/lib/documents/visibility'
import { DOCUMENT_COPY_RUN_LIFECYCLE, type DocumentCopyRunStatus } from './types'

export interface CopyCandidate {
  id: string
  scope: string
  projectId: string | null
  ownerUserId: string | null
  folderId: string | null
  filename: string
  displayName: string | null
}

const candidateColumns = {
  id: documents.id,
  scope: documents.scope,
  projectId: documents.projectId,
  ownerUserId: documents.ownerUserId,
  folderId: documents.folderId,
  filename: documents.filename,
  displayName: documents.displayName,
}

export async function findCopyCandidates(
  organizationId: string,
  userId: string,
  ids: readonly string[]
): Promise<CopyCandidate[]> {
  if (ids.length === 0) return []
  return withTenant({ organizationId }, () =>
    getDb()
      .select(candidateColumns)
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

export { findFolderCandidates, type FolderCandidate } from '@/lib/projects/document-bin-runs/repository'

export async function findCopyCandidatesInFolders(
  organizationId: string,
  userId: string,
  shelf: DocumentShelf,
  folderIds: readonly string[],
  limit: number
): Promise<CopyCandidate[]> {
  if (folderIds.length === 0) return []
  return withTenant({ organizationId }, () =>
    getDb()
      .select(candidateColumns)
      .from(documents)
      .where(
        and(
          shelfDocumentWhere(shelf, organizationId),
          inArray(documents.folderId, [...folderIds]),
          documentVisibleTo(memberReader(userId))
        )
      )
      .orderBy(documents.folderId, documents.filename)
      .limit(limit)
  )
}

export async function listChildFolders(
  organizationId: string,
  shelf: DocumentShelf,
  parentId: string | null
): Promise<{ id: string; name: string }[]> {
  return withTenant({ organizationId }, () =>
    getDb()
      .select({ id: projectFolders.id, name: projectFolders.name })
      .from(projectFolders)
      .where(
        and(
          shelfFolderWhere(shelf, organizationId),
          parentId ? eq(projectFolders.parentId, parentId) : isNull(projectFolders.parentId)
        )
      )
  )
}

export type NewDocumentCopyRun = Pick<
  typeof documentCopyRuns.$inferInsert,
  'organizationId' | 'scope' | 'projectId' | 'targetScope' | 'targetProjectId' | 'requestedBy' | 'status' | 'targetFolderId' | 'items' | 'refusals' | 'jobId'
>

export type DocumentCopyRunPatch = Partial<
  Pick<
    DocumentCopyRun,
    | 'status'
    | 'items'
    | 'cursor'
    | 'copied'
    | 'refusals'
    | 'conflicts'
    | 'skippedIds'
    | 'removeCursor'
    | 'removed'
    | 'removeFailures'
    | 'jobId'
    | 'finishedAt'
  >
>

export async function insertDocumentCopyRun(run: NewDocumentCopyRun): Promise<DocumentCopyRun> {
  const [row] = await withTenant({ organizationId: run.organizationId }, () =>
    getDb().insert(documentCopyRuns).values(run).returning()
  )
  return row
}

export async function findDocumentCopyRun(organizationId: string, runId: string): Promise<DocumentCopyRun | null> {
  const [row] = await withTenant({ organizationId }, () =>
    getDb()
      .select()
      .from(documentCopyRuns)
      .where(and(eq(documentCopyRuns.organizationId, organizationId), eq(documentCopyRuns.id, runId)))
      .limit(1)
  )
  return row ?? null
}

export async function updateDocumentCopyRun(
  organizationId: string,
  runId: string,
  from: readonly DocumentCopyRunStatus[],
  patch: DocumentCopyRunPatch,
  expected: { cursor?: number; removeCursor?: number } = {}
): Promise<DocumentCopyRun | null> {
  const [row] = await withTenant({ organizationId }, () =>
    getDb()
      .update(documentCopyRuns)
      .set({ ...patch, updatedAt: sql`now()` })
      .where(
        and(
          eq(documentCopyRuns.organizationId, organizationId),
          eq(documentCopyRuns.id, runId),
          inArray(documentCopyRuns.status, [...from]),
          expected.cursor === undefined ? undefined : eq(documentCopyRuns.cursor, expected.cursor),
          expected.removeCursor === undefined ? undefined : eq(documentCopyRuns.removeCursor, expected.removeCursor)
        )
      )
      .returning()
  )
  return row ?? null
}

export const COPY_RUN_STALL_MS = 2 * 60 * 1000

export async function failStalledDocumentCopyRun(organizationId: string, runId: string): Promise<DocumentCopyRun | null> {
  const [row] = await withTenant({ organizationId }, () =>
    getDb()
      .update(documentCopyRuns)
      .set({ status: 'failed', finishedAt: sql`now()`, updatedAt: sql`now()` })
      .where(
        and(
          eq(documentCopyRuns.organizationId, organizationId),
          eq(documentCopyRuns.id, runId),
          inArray(documentCopyRuns.status, [...DOCUMENT_COPY_RUN_LIFECYCLE.sourcesOf('fail')]),
          lt(documentCopyRuns.updatedAt, sql`now() - make_interval(secs => ${COPY_RUN_STALL_MS / 1000})`),
          sql`NOT EXISTS (
            SELECT 1 FROM ${bffJobQueue}
            WHERE ${bffJobQueue.jobId} = ${documentCopyRuns.jobId}
              AND ${bffJobQueue.lane} = ${organizationId}
              AND ${bffJobQueue.status} IN ('queued', 'claimed')
          )`
        )
      )
      .returning()
  )
  return row ?? null
}
