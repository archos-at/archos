import 'server-only'
import { and, asc, eq, inArray, isNotNull } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { documents } from '@/lib/db/schema/documents'
import { withTenant } from '@/lib/db/tenant-context'
import type { DocumentReader } from '@/lib/documents/document-reader'
import { documentVisibleTo } from '@/lib/documents/visibility'
import { knowledgeRecords } from '@/lib/db/schema/knowledge-records'

export interface EntryDocument {
  id: string
  fileName: string
  folderId: string | null
  textWithheld?: boolean
}

export async function visibleOfficeDocuments(
  organizationId: string,
  ids: readonly string[],
  reader: DocumentReader
): Promise<Map<string, EntryDocument>> {
  if (ids.length === 0) return new Map()
  const rows = await withTenant({ organizationId }, () =>
    getDb()
      .select({
        id: documents.id,
        filename: documents.filename,
        displayName: documents.displayName,
        folderId: documents.folderId,
        status: documents.status,
      })
      .from(documents)
      .where(
        and(
          inArray(documents.id, [...ids]),
          eq(documents.organizationId, organizationId),
          eq(documents.scope, 'office_shelf'),
          documentVisibleTo(reader)
        )
      )
  )
  return new Map(
    rows.map((row) => [
      row.id,
      {
        id: row.id,
        fileName: row.displayName ?? row.filename,
        folderId: row.folderId,
        textWithheld: row.status === 'stored',
      },
    ])
  )
}

export async function listOrganizationsWithOfficeEditions(limit: number): Promise<string[]> {
  const rows = await getDb()
    .selectDistinct({ organizationId: knowledgeRecords.organizationId })
    .from(knowledgeRecords)
    .where(and(isNotNull(knowledgeRecords.organizationId), eq(knowledgeRecords.type, 'edition'), isNotNull(knowledgeRecords.headRevisionId)))
    .orderBy(asc(knowledgeRecords.organizationId))
    .limit(limit)
  return rows.flatMap((row) => (row.organizationId ? [row.organizationId] : []))
}
