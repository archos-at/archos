import 'server-only'
import { and, eq, inArray, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { documentAnnotations } from '@/lib/db/schema/document-annotations'
import { withTenant } from '@/lib/db/tenant-context'

/** The highest number any of these documents gave, for a sheet whose revisions are separate files. */
export async function sheetNumberFloor(organizationId: string, documentIds: readonly string[]): Promise<number> {
  if (documentIds.length === 0) return 0
  const [row] = await withTenant({ organizationId }, () =>
    getDb()
      .select({ highest: sql<number | string | null>`max(${documentAnnotations.number})` })
      .from(documentAnnotations)
      .where(and(eq(documentAnnotations.organizationId, organizationId), inArray(documentAnnotations.documentId, [...documentIds])))
  )
  return Number(row?.highest ?? 0)
}
