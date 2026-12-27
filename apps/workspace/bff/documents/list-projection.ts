import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { FolderItem } from '@/features/documents/components/project-file-workspace'
import type { DocumentWireRow } from '@/features/documents/lib/file-item'
import type { ProjectFolderRow } from '@/lib/projects/folder-service'
import type { ListedDocument } from './shelf-listing'
import { summarizeDocumentVersions } from './lifecycle'
import { indexDisagreement, withIndexInName } from './index-in-name'
import { documentsDrawnOnPageOne } from '@/lib/sheets/drawn-documents'
import { entryIdsForDocuments } from '@/lib/base-knowledge/store/document-entries'
import { mailThreadsOfDocuments, type DocumentMailThread } from '@/lib/mail-thread/document-threads'
import { pageFactsOf } from '@/lib/pages/shelf-facts'
import type { PageShelfFacts } from '@/lib/pages/shelf-facts-wire'
import type { DocumentVersionState } from './lifecycle-types'

export function toDocumentWireRow(
  row: ListedDocument,
  summary?: { versionCount: number; state: DocumentVersionState; newestAt?: Date },
): DocumentWireRow & {
  collectionName: string
  updatedAt: string
} {
  return {
    versionState: summary?.state ?? null,
    versionCount: summary?.versionCount ?? null,
    lifecycle: row.lifecycle,
    id: row.id,
    filename: row.filename,
    displayName: row.displayName,
    fileSize: row.fileSize,
    contentType: row.contentType,
    status: row.status,
    authoredBy: row.authoredBy,
    collectionName: row.collectionName,
    folderId: row.folderId,
    originPath: row.originPath,
    contentHash: row.contentHash,
    createdAt: row.createdAt.toISOString(),
    editedAt: (summary?.newestAt ?? row.createdAt).toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    errorMessage: row.errorMessage,
    quarantine: row.quarantine ?? null,
    summary: row.summary ?? null,
    pageCount: row.pageCount ?? null,
    chunkCount: row.chunkCount ?? null,
    contentTypes: row.contentTypes ?? null,
    tags: row.tags ?? null,
    topics: row.topics ?? null,
    capture: row.capture ?? null,
    revisionFacts: row.revisionFacts ?? null,
    dossier: row.dossier ?? null,
    docReferences: row.docReferences ?? null,
    coverage: row.coverage ?? null,
    revision: row.revision ?? null,
    inFlight: row.inFlight ?? null,
    retryable: row.retryable ?? true,
    assignees: row.assignees,
    sourceDeletedAt: row.sourceDeletedAt ?? null,
    marks: row.marks ?? null,
    modelCopy: row.modelCopy ?? null,
  }
}

export async function toDocumentWireRows(
  session: AuthorizedSession,
  rows: ListedDocument[],
  { officeShelf = false }: { officeShelf?: boolean } = {},
): Promise<Array<ReturnType<typeof toDocumentWireRow> & { baseKnowledgeEntryId: string | null; mailThread: DocumentMailThread | null; pageFacts: PageShelfFacts | null }>> {
  const { organizationId } = session
  const ids = rows.map((row) => row.id)
  const shelfIds = officeShelf ? ids : []
  const contradicted = rows.filter((row) => indexDisagreement(row)).map((row) => row.id)
  const [versions, entries, threads, pages, drawn] = await Promise.all([
    summarizeDocumentVersions(organizationId, ids),
    entryIdsForDocuments(organizationId, shelfIds),
    officeShelf ? new Map() : mailThreadsOfDocuments(organizationId, ids),
    pageFactsOf(session, rows),
    documentsDrawnOnPageOne(organizationId, contradicted),
  ])
  return rows.map((row) => {
    const listed = toDocumentWireRow(row, versions.get(row.id))
    const pageFacts = pages.get(row.id) ?? null
    return {
      ...listed,
      revisionFacts: withIndexInName(row, drawn.has(row.id)),
      editedAt: pageFacts?.editedAt ?? listed.editedAt,
      baseKnowledgeEntryId: entries.get(row.id) ?? null,
      mailThread: threads.get(row.id) ?? null,
      pageFacts,
    }
  })
}

export function toFolderWireRow(row: ProjectFolderRow): FolderItem {
  return {
    id: row.id,
    parentId: row.parentId,
    name: row.name,
    path: row.path,
    ownAccess: row.ownAccess,
    access: row.access,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}
