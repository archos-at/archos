import 'server-only'
import { and, eq, inArray, isNull } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { documentCopyRuns } from '@/lib/db/schema/document-copy-runs'
import { documents } from '@/lib/db/schema/documents'
import { projectFolders } from '@/lib/db/schema/project-folders'
import { withTenant } from '@/lib/db/tenant-context'
import { shelfDocumentWhere, shelfFolderWhere, type DocumentShelf } from '@/lib/documents/shelf'
import { shelvedDocumentColumns, type ShelvedDocument } from '@/lib/documents/shelved-document'
import { documentVisibleTo, memberReader } from '@/lib/documents/visibility'
import { runStore } from '@/lib/projects/run-store'
import { DOCUMENT_COPY_RUN_LIFECYCLE } from './types'

export interface CopyCandidate extends ShelvedDocument {
  projectId: string | null
  ownerUserId: string | null
  displayName: string | null
}

const candidateColumns = {
  ...shelvedDocumentColumns,
  projectId: documents.projectId,
  ownerUserId: documents.ownerUserId,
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

export const {
  insertRun: insertDocumentCopyRun,
  findRun: findDocumentCopyRun,
  updateRun: updateDocumentCopyRun,
  failStalledRun: failStalledDocumentCopyRun,
} = runStore(documentCopyRuns, DOCUMENT_COPY_RUN_LIFECYCLE)
