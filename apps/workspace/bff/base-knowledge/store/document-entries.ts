import 'server-only'
import { and, eq, inArray, isNull } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { knowledgeRecords } from '@/lib/db/schema/knowledge-records'
import { withTenant } from '@/lib/db/tenant-context'

export async function entryIdsForDocuments(organizationId: string, documentIds: readonly string[]): Promise<Map<string, string>> {
  if (documentIds.length === 0) return new Map()
  const rows = await withTenant({ organizationId }, () =>
    getDb()
      .select({ id: knowledgeRecords.id, documentId: knowledgeRecords.documentId })
      .from(knowledgeRecords)
      .where(
        and(
          eq(knowledgeRecords.organizationId, organizationId),
          eq(knowledgeRecords.type, 'edition'),
          inArray(knowledgeRecords.documentId, [...documentIds]),
          isNull(knowledgeRecords.unlistedAt)
        )
      )
  )
  return new Map(rows.flatMap((row) => (row.documentId ? [[row.documentId, row.id] as const] : [])))
}
