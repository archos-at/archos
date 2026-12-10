import 'server-only'
import { and, eq, inArray, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { annotationNumberFloors } from '@/lib/db/schema/annotation-number-floors'
import { documentAnnotations } from '@/lib/db/schema/document-annotations'
import { withTenant } from '@/lib/db/tenant-context'

export const floorOf = (documentIds: readonly string[]) =>
  sql`SELECT max(${annotationNumberFloors.floor}) FROM ${annotationNumberFloors} WHERE ${inArray(annotationNumberFloors.documentId, [...documentIds])}`

/** The highest number any of these documents gave or kept as its floor, for a sheet whose revisions are separate files. */
export async function sheetNumberFloor(organizationId: string, documentIds: readonly string[]): Promise<number> {
  if (documentIds.length === 0) return 0
  const [row] = await withTenant({ organizationId }, () =>
    getDb()
      .select({ highest: sql<number | string | null>`greatest(max(${documentAnnotations.number}), (${floorOf(documentIds)}))` })
      .from(documentAnnotations)
      .where(and(eq(documentAnnotations.organizationId, organizationId), inArray(documentAnnotations.documentId, [...documentIds])))
  )
  return Number(row?.highest ?? 0)
}
