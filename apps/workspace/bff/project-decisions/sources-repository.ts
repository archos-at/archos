import 'server-only'
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { documentVersions } from '@/lib/db/schema/document-versions'
import { documents } from '@/lib/db/schema/documents'
import { projectDecisionSources, type ProjectDecisionSourceRow } from '@/lib/db/schema/project-decisions'
import { projectFolders } from '@/lib/db/schema/project-folders'
import { withTenant } from '@/lib/db/tenant-context'
import { documentVisibleTo, memberReader } from '@/lib/documents/visibility'
import type { DecisionScope } from './repository'

/** Oldest first; those taken off only for the history. */
export async function listDecisionSources(
  { organizationId }: DecisionScope,
  decisionIds: readonly string[],
  which: 'attached' | 'ever' = 'attached'
): Promise<ProjectDecisionSourceRow[]> {
  if (decisionIds.length === 0) return []
  const table = projectDecisionSources
  return withTenant({ organizationId }, () =>
    getDb()
      .select()
      .from(table)
      .where(and(eq(table.organizationId, organizationId), inArray(table.decisionId, [...decisionIds]), which === 'attached' ? isNull(table.removedRevision) : undefined))
      .orderBy(asc(table.createdAt), asc(table.id))
  )
}

export interface AttachedDocument {
  readonly id: string
  readonly filename: string
  readonly displayName: string | null
  readonly folderId: string | null
  readonly inBin: boolean
  /** Screened, or the reader's own upload; the folder is asked apart. */
  readonly screened: boolean
  readonly contentHash: string | null
  readonly changedAt: Date
}

export async function documentsAttached({ organizationId, projectId }: DecisionScope, userId: string, documentIds: readonly string[]): Promise<Map<string, AttachedDocument>> {
  if (documentIds.length === 0) return new Map()
  const rows = await withTenant({ organizationId }, () =>
    getDb()
      .select({
        id: documents.id,
        filename: documents.filename,
        displayName: documents.displayName,
        folderId: documents.folderId,
        inBin: sql<boolean>`${projectFolders.deletedAt} IS NOT NULL`,
        screened: sql<boolean>`${documentVisibleTo(memberReader(userId))}`,
        contentHash: documents.contentHash,
        changedAt: sql`coalesce(${documentVersions.publishedAt}, ${documentVersions.createdAt}, ${documents.createdAt})`.mapWith(documents.createdAt),
      })
      .from(documents)
      .leftJoin(projectFolders, and(eq(projectFolders.id, documents.folderId), eq(projectFolders.organizationId, organizationId)))
      .leftJoin(documentVersions, and(eq(documentVersions.id, documents.publishedVersionId), eq(documentVersions.organizationId, organizationId)))
      .where(and(eq(documents.organizationId, organizationId), eq(documents.projectId, projectId), inArray(documents.id, [...new Set(documentIds)])))
  )
  return new Map(rows.map((row) => [row.id, row]))
}

export const stateKey = (documentId: string, contentHash: string): string => `${documentId}:${contentHash}`

/** The kept version that holds each attached state, where there is one: a document never replaced has no versions. */
export async function versionsOfStates(
  { organizationId }: DecisionScope,
  states: readonly { documentId: string; contentHash: string }[]
): Promise<Map<string, string>> {
  if (states.length === 0) return new Map()
  const rows = await withTenant({ organizationId }, () =>
    getDb()
      .select({ id: documentVersions.id, documentId: documentVersions.documentId, contentHash: documentVersions.contentHash })
      .from(documentVersions)
      .where(
        and(
          eq(documentVersions.organizationId, organizationId),
          inArray(documentVersions.documentId, states.map((one) => one.documentId)),
          inArray(documentVersions.contentHash, states.map((one) => one.contentHash)),
          inArray(documentVersions.state, ['published', 'superseded'])
        )
      )
      .orderBy(asc(documentVersions.versionNumber))
  )
  return new Map(rows.flatMap((row) => (row.contentHash === null ? [] : [[stateKey(row.documentId, row.contentHash), row.id]])))
}
