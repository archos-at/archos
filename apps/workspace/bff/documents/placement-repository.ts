import 'server-only'
import { and, asc, eq, gt, inArray, ne, or } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { withTenant } from '@/lib/db/tenant-context'
import { documents } from '@/lib/db/schema/documents'

export interface PlacementRow {
  id: string
  folderId: string | null
  collectionName: string
}

const placementColumns = {
  id: documents.id,
  folderId: documents.folderId,
  collectionName: documents.collectionName,
}

export const PLACEMENT_PAGE = 500

export async function listPlacementRows(
  organizationId: string,
  projectId: string,
  projectCollection: string,
  restrictedSubtree: readonly string[],
  afterId: string | null
): Promise<PlacementRow[]> {
  const db = getDb()
  const candidates = or(
    ne(documents.collectionName, projectCollection),
    ...(restrictedSubtree.length > 0 ? [inArray(documents.folderId, [...restrictedSubtree])] : [])
  )
  return withTenant({ organizationId }, () =>
    db
      .select(placementColumns)
      .from(documents)
      .where(
        and(
          eq(documents.organizationId, organizationId),
          eq(documents.projectId, projectId),
          eq(documents.scope, 'project'),
          candidates,
          ...(afterId ? [gt(documents.id, afterId)] : [])
        )
      )
      .orderBy(asc(documents.id))
      .limit(PLACEMENT_PAGE)
  )
}

export async function repointPlacementRow(
  organizationId: string,
  documentId: string,
  move: { from: string; to: string }
): Promise<boolean> {
  const db = getDb()
  try {
    const updated = await withTenant({ organizationId }, () =>
      db
        .update(documents)
        .set({ collectionName: move.to, updatedAt: new Date() })
        .where(
          and(
            eq(documents.id, documentId),
            eq(documents.organizationId, organizationId),
            eq(documents.collectionName, move.from)
          )
        )
        .returning({ id: documents.id })
    )
    return updated.length > 0
  } catch (error) {
    console.warn(`[placement] could not move document ${documentId} to ${move.to}:`, error)
    return false
  }
}
