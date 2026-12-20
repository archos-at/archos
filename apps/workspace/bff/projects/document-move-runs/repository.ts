import 'server-only'
import { and, eq, inArray, lt, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { bffJobQueue } from '@/lib/db/schema/bff-job-queue'
import { documentMoveRuns, type DocumentMoveRun } from '@/lib/db/schema/document-move-runs'
import { documents } from '@/lib/db/schema/documents'
import { withTenant } from '@/lib/db/tenant-context'
import { documentVisibleTo, memberReader } from '@/lib/documents/visibility'
import { DOCUMENT_MOVE_RUN_LIFECYCLE, type DocumentMoveRunStatus } from './types'

export { findFolderCandidates, type FolderCandidate } from '@/lib/projects/document-bin-runs/repository'

export interface MoveCandidate {
  id: string
  scope: string
  projectId: string | null
  ownerUserId: string | null
  folderId: string | null
}

export async function findMoveCandidates(
  organizationId: string,
  userId: string,
  ids: readonly string[]
): Promise<MoveCandidate[]> {
  if (ids.length === 0) return []
  return withTenant({ organizationId }, () =>
    getDb()
      .select({
        id: documents.id,
        scope: documents.scope,
        projectId: documents.projectId,
        ownerUserId: documents.ownerUserId,
        folderId: documents.folderId,
      })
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

export type NewDocumentMoveRun = Pick<
  typeof documentMoveRuns.$inferInsert,
  'organizationId' | 'scope' | 'projectId' | 'requestedBy' | 'status' | 'targetFolderId' | 'items' | 'refusals' | 'jobId'
>

export type DocumentMoveRunPatch = Partial<
  Pick<
    DocumentMoveRun,
    | 'status'
    | 'items'
    | 'cursor'
    | 'moved'
    | 'refusals'
    | 'conflicts'
    | 'skippedIds'
    | 'returnCursor'
    | 'returned'
    | 'returnFailures'
    | 'jobId'
    | 'finishedAt'
  >
>

export async function insertDocumentMoveRun(run: NewDocumentMoveRun): Promise<DocumentMoveRun> {
  const [row] = await withTenant({ organizationId: run.organizationId }, () =>
    getDb().insert(documentMoveRuns).values(run).returning()
  )
  return row
}

export async function findDocumentMoveRun(organizationId: string, runId: string): Promise<DocumentMoveRun | null> {
  const [row] = await withTenant({ organizationId }, () =>
    getDb()
      .select()
      .from(documentMoveRuns)
      .where(and(eq(documentMoveRuns.organizationId, organizationId), eq(documentMoveRuns.id, runId)))
      .limit(1)
  )
  return row ?? null
}

export async function updateDocumentMoveRun(
  organizationId: string,
  runId: string,
  from: readonly DocumentMoveRunStatus[],
  patch: DocumentMoveRunPatch,
  expected: { cursor?: number; returnCursor?: number } = {}
): Promise<DocumentMoveRun | null> {
  const [row] = await withTenant({ organizationId }, () =>
    getDb()
      .update(documentMoveRuns)
      .set({ ...patch, updatedAt: sql`now()` })
      .where(
        and(
          eq(documentMoveRuns.organizationId, organizationId),
          eq(documentMoveRuns.id, runId),
          inArray(documentMoveRuns.status, [...from]),
          expected.cursor === undefined ? undefined : eq(documentMoveRuns.cursor, expected.cursor),
          expected.returnCursor === undefined ? undefined : eq(documentMoveRuns.returnCursor, expected.returnCursor)
        )
      )
      .returning()
  )
  return row ?? null
}

export const MOVE_RUN_STALL_MS = 2 * 60 * 1000

export async function failStalledDocumentMoveRun(organizationId: string, runId: string): Promise<DocumentMoveRun | null> {
  const [row] = await withTenant({ organizationId }, () =>
    getDb()
      .update(documentMoveRuns)
      .set({ status: 'failed', finishedAt: sql`now()`, updatedAt: sql`now()` })
      .where(
        and(
          eq(documentMoveRuns.organizationId, organizationId),
          eq(documentMoveRuns.id, runId),
          inArray(documentMoveRuns.status, [...DOCUMENT_MOVE_RUN_LIFECYCLE.sourcesOf('fail')]),
          lt(documentMoveRuns.updatedAt, sql`now() - make_interval(secs => ${MOVE_RUN_STALL_MS / 1000})`),
          sql`NOT EXISTS (
            SELECT 1 FROM ${bffJobQueue}
            WHERE ${bffJobQueue.jobId} = ${documentMoveRuns.jobId}
              AND ${bffJobQueue.lane} = ${organizationId}
              AND ${bffJobQueue.status} IN ('queued', 'claimed')
          )`
        )
      )
      .returning()
  )
  return row ?? null
}
