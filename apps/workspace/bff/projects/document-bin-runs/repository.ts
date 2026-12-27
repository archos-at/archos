import 'server-only'
import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { executeRows } from '@/lib/db/execute-rows'
import { documentBinRuns } from '@/lib/db/schema/document-bin-runs'
import { documents } from '@/lib/db/schema/documents'
import { projectFolders } from '@/lib/db/schema/project-folders'
import { withTenant } from '@/lib/db/tenant-context'
import { shelvedDocumentColumns, type ShelvedDocument } from '@/lib/documents/shelved-document'
import { documentVisibleTo, memberReader } from '@/lib/documents/visibility'
import { runStore } from '@/lib/projects/run-store'
import { DOCUMENT_BIN_RUN_LIFECYCLE } from './types'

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

export const {
  insertRun: insertDocumentBinRun,
  findRun: findDocumentBinRun,
  updateRun: updateDocumentBinRun,
  failStalledRun: failStalledDocumentBinRun,
} = runStore(documentBinRuns, DOCUMENT_BIN_RUN_LIFECYCLE)
