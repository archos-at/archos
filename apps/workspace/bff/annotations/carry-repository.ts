import 'server-only'
import { and, eq, isNotNull, isNull, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { documentAnnotations, type DocumentAnnotationRow } from '@/lib/db/schema/document-annotations'
import { withTenant } from '@/lib/db/tenant-context'
import type { CarriedPlace } from './carry-place'
import type { CarryPlace } from './carry-wire'
import { NOT_DONE } from './not-done'

type Carried = Pick<DocumentAnnotationRow, 'id' | 'organizationId' | 'documentId' | 'versionId' | 'page' | 'x' | 'y' | 'w' | 'h'>

const sameVersion = (versionId: string | null) => sql`${documentAnnotations.versionId} IS NOT DISTINCT FROM ${versionId}`

export async function carryInPlace(mark: Carried, to: string, place: CarriedPlace, carryPlace: CarryPlace): Promise<boolean> {
  const before = { versionId: mark.versionId ?? null, page: mark.page, x: mark.x, y: mark.y, w: mark.w, h: mark.h }
  const rows = await withTenant({ organizationId: mark.organizationId }, () =>
    getDb()
      .update(documentAnnotations)
      .set({ versionId: to, ...place, carryPlace, carryBefore: before, updatedAt: new Date() })
      .where(
        and(
          eq(documentAnnotations.organizationId, mark.organizationId),
          eq(documentAnnotations.documentId, mark.documentId),
          eq(documentAnnotations.id, mark.id),
          eq(documentAnnotations.status, 'open'),
          isNull(documentAnnotations.delegatedBy),
          sameVersion(mark.versionId ?? null)
        )
      )
      .returning({ id: documentAnnotations.id })
  )
  return rows.length > 0
}

export async function markCarryPlace(organizationId: string, annotationId: string, carryPlace: CarryPlace): Promise<void> {
  await withTenant({ organizationId }, () =>
    getDb()
      .update(documentAnnotations)
      .set({ carryPlace })
      .where(and(eq(documentAnnotations.organizationId, organizationId), eq(documentAnnotations.id, annotationId)))
  )
}

export async function undoInPlace(mark: Carried & Pick<DocumentAnnotationRow, 'carryBefore'>): Promise<boolean> {
  const before = mark.carryBefore
  if (!before) return false
  const rows = await withTenant({ organizationId: mark.organizationId }, () =>
    getDb()
      .update(documentAnnotations)
      .set({
        versionId: before.versionId,
        page: before.page,
        x: before.x,
        y: before.y,
        w: before.w,
        h: before.h,
        carryPlace: null,
        carryBefore: null,
        carryDeclinedTo: mark.versionId ?? null,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(documentAnnotations.organizationId, mark.organizationId),
          eq(documentAnnotations.id, mark.id),
          eq(documentAnnotations.status, 'open'),
          isNotNull(documentAnnotations.carryPlace),
          sameVersion(mark.versionId ?? null)
        )
      )
      .returning({ id: documentAnnotations.id })
  )
  return rows.length > 0
}

class SourceMovedOn extends Error {}

export async function undoAcross(carried: Carried, sourceId: string, closedBy: string): Promise<boolean> {
  const { organizationId } = carried
  const now = new Date()
  return withTenant({ organizationId }, () =>
    getDb().transaction(async (tx) => {
      const dismissed = await tx
        .update(documentAnnotations)
        .set({ status: 'dismissed', closedBy, closedAt: now, carryPlace: null, carryUndone: true, ...NOT_DONE, delegatedBy: null, delegatedAt: null, updatedAt: now })
        .where(
          and(
            eq(documentAnnotations.organizationId, organizationId),
            eq(documentAnnotations.id, carried.id),
            eq(documentAnnotations.carriedFromId, sourceId),
            eq(documentAnnotations.status, 'open'),
            isNotNull(documentAnnotations.carryPlace)
          )
        )
        .returning({ id: documentAnnotations.id })
      if (dismissed.length === 0) return false
      const reopened = await tx
        .update(documentAnnotations)
        .set({ status: 'open', closedBy: null, closedAt: null, carryDeclinedTo: carried.versionId ?? null, updatedAt: now })
        .where(and(eq(documentAnnotations.organizationId, organizationId), eq(documentAnnotations.id, sourceId), eq(documentAnnotations.status, 'resolved')))
        .returning({ id: documentAnnotations.id })
      if (reopened.length === 0) throw new SourceMovedOn()
      return true
    })
  ).catch((error: unknown) => {
    if (error instanceof SourceMovedOn) return false
    throw error
  })
}
