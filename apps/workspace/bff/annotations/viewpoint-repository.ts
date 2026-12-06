import 'server-only'
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import type { DbTransaction } from '@/lib/db/executor'
import { annotationViewpoints, type AnnotationViewpointRow, type NewAnnotationViewpointRow } from '@/lib/db/schema/annotation-viewpoints'
import { withTenant } from '@/lib/db/tenant-context'
import type { SnapshotType } from './viewpoint-wire'

export async function insertViewpoint(tx: DbTransaction, values: NewAnnotationViewpointRow): Promise<AnnotationViewpointRow> {
  const [row] = await tx.insert(annotationViewpoints).values(values).returning()
  return row
}

export async function latestViewpoints(
  organizationId: string,
  annotationIds: readonly string[]
): Promise<Map<string, AnnotationViewpointRow>> {
  const latest = new Map<string, AnnotationViewpointRow>()
  if (annotationIds.length === 0) return latest
  const rows = await withTenant({ organizationId }, () =>
    getDb()
      .selectDistinctOn([annotationViewpoints.annotationId])
      .from(annotationViewpoints)
      .where(and(eq(annotationViewpoints.organizationId, organizationId), inArray(annotationViewpoints.annotationId, [...annotationIds])))
      .orderBy(annotationViewpoints.annotationId, desc(annotationViewpoints.createdAt), desc(annotationViewpoints.id))
  )
  for (const row of rows) latest.set(row.annotationId, row)
  return latest
}

export async function viewpointsOf(organizationId: string, annotationId: string): Promise<AnnotationViewpointRow[]> {
  return withTenant({ organizationId }, () =>
    getDb()
      .select()
      .from(annotationViewpoints)
      .where(and(eq(annotationViewpoints.organizationId, organizationId), eq(annotationViewpoints.annotationId, annotationId)))
      .orderBy(desc(annotationViewpoints.createdAt), desc(annotationViewpoints.id))
  )
}

export async function findViewpoint(organizationId: string, annotationId: string, viewpointId?: string): Promise<AnnotationViewpointRow | null> {
  const rows = await viewpointsOf(organizationId, annotationId)
  return (viewpointId ? rows.find((row) => row.id === viewpointId) : rows[0]) ?? null
}

export interface StoredSnapshot {
  bucket: string
  key: string
  contentType: SnapshotType
  bytes: number
}

export async function setSnapshotOnce(organizationId: string, viewpointId: string, snapshot: StoredSnapshot): Promise<boolean> {
  const rows = await withTenant({ organizationId }, () =>
    getDb()
      .update(annotationViewpoints)
      .set({ bucket: snapshot.bucket, snapshotKey: snapshot.key, snapshotType: snapshot.contentType, snapshotBytes: snapshot.bytes })
      .where(
        and(
          eq(annotationViewpoints.organizationId, organizationId),
          eq(annotationViewpoints.id, viewpointId),
          isNull(annotationViewpoints.snapshotKey)
        )
      )
      .returning({ id: annotationViewpoints.id })
  )
  return rows.length > 0
}

export async function snapshotObjectsOf(organizationId: string, annotationId: string): Promise<{ bucket: string; key: string }[]> {
  const rows = await withTenant({ organizationId }, () =>
    getDb()
      .select({ bucket: annotationViewpoints.bucket, key: annotationViewpoints.snapshotKey })
      .from(annotationViewpoints)
      .where(
        and(
          eq(annotationViewpoints.organizationId, organizationId),
          eq(annotationViewpoints.annotationId, annotationId),
          sql`${annotationViewpoints.snapshotKey} IS NOT NULL`
        )
      )
  )
  return rows.flatMap((row) => (row.bucket && row.key ? [{ bucket: row.bucket, key: row.key }] : []))
}
