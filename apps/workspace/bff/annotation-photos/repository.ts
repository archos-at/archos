import 'server-only'
import { and, asc, count, eq, inArray, isNull, lt, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import type { DbExecutor } from '@/lib/db/executor'
import { annotationPhotos, type AnnotationPhotoRow, type NewAnnotationPhotoRow } from '@/lib/db/schema/annotation-photos'
import { documentAnnotations } from '@/lib/db/schema/document-annotations'
import { withTenant } from '@/lib/db/tenant-context'

export class TooManyDraftsError extends Error {}

const draftsOf = (organizationId: string, documentId: string, addedBy: string) =>
  and(
    eq(annotationPhotos.organizationId, organizationId),
    eq(annotationPhotos.documentId, documentId),
    eq(annotationPhotos.addedBy, addedBy),
    isNull(annotationPhotos.annotationId)
  )

export async function insertDraftPhoto(values: NewAnnotationPhotoRow, maxDrafts: number): Promise<AnnotationPhotoRow> {
  const db = getDb()
  return withTenant({ organizationId: values.organizationId }, () =>
    db.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtextextended(${`annotation_photo_drafts:${values.documentId}:${values.addedBy}`}, 0))`
      )
      const [held] = await tx
        .select({ n: count() })
        .from(annotationPhotos)
        .where(draftsOf(values.organizationId, values.documentId, values.addedBy))
      if (Number(held?.n ?? 0) >= maxDrafts) throw new TooManyDraftsError()
      const [row] = await tx.insert(annotationPhotos).values(values).returning()
      return row
    })
  )
}

/** Drafts their adder left unsent since `before`: the composer they were added in is long gone. */
export async function deleteStaleDrafts(organizationId: string, documentId: string, addedBy: string, before: Date): Promise<AnnotationPhotoRow[]> {
  const db = getDb()
  return withTenant({ organizationId }, () =>
    db
      .delete(annotationPhotos)
      .where(and(draftsOf(organizationId, documentId, addedBy), lt(annotationPhotos.addedAt, before)))
      .returning()
  )
}

export async function countOwnDrafts(
  organizationId: string,
  documentId: string,
  addedBy: string,
  photoIds: readonly string[]
): Promise<number> {
  if (photoIds.length === 0) return 0
  const db = getDb()
  const [row] = await withTenant({ organizationId }, () =>
    db
      .select({ n: count() })
      .from(annotationPhotos)
      .where(and(draftsOf(organizationId, documentId, addedBy), inArray(annotationPhotos.id, [...photoIds])))
  )
  return Number(row?.n ?? 0)
}

export interface AttachPhotos {
  organizationId: string
  documentId: string
  addedBy: string
  photoIds: readonly string[]
  annotationId: string
  replyId: string | null
}

/** Runs in the transaction that writes the message, so a message and its photos land together. */
export async function attachDraftPhotos(executor: DbExecutor, input: AttachPhotos): Promise<number> {
  if (input.photoIds.length === 0) return 0
  const rows = await executor
    .update(annotationPhotos)
    .set({ annotationId: input.annotationId, replyId: input.replyId, attachedAt: new Date() })
    .where(and(draftsOf(input.organizationId, input.documentId, input.addedBy), inArray(annotationPhotos.id, [...input.photoIds])))
    .returning({ id: annotationPhotos.id })
  return rows.length
}

export async function listMessagePhotos(organizationId: string, annotationIds: readonly string[]): Promise<AnnotationPhotoRow[]> {
  if (annotationIds.length === 0) return []
  const db = getDb()
  return withTenant({ organizationId }, () =>
    db
      .select()
      .from(annotationPhotos)
      .where(and(eq(annotationPhotos.organizationId, organizationId), inArray(annotationPhotos.annotationId, [...annotationIds])))
      .orderBy(asc(annotationPhotos.addedAt), asc(annotationPhotos.id))
  )
}

export interface PhotoWithItem {
  photo: AnnotationPhotoRow
  /** Who outside the office may see the annotation the photo belongs to; null while the photo is a draft. */
  sharedWith: string[] | null
}

export async function findPhotoWithItem(organizationId: string, documentId: string, photoId: string): Promise<PhotoWithItem | null> {
  const db = getDb()
  const [row] = await withTenant({ organizationId }, () =>
    db
      .select({ photo: annotationPhotos, sharedWith: documentAnnotations.sharedWith })
      .from(annotationPhotos)
      .leftJoin(
        documentAnnotations,
        and(
          eq(documentAnnotations.id, annotationPhotos.annotationId),
          eq(documentAnnotations.organizationId, annotationPhotos.organizationId),
          eq(documentAnnotations.documentId, annotationPhotos.documentId)
        )
      )
      .where(
        and(
          eq(annotationPhotos.organizationId, organizationId),
          eq(annotationPhotos.documentId, documentId),
          eq(annotationPhotos.id, photoId)
        )
      )
      .limit(1)
  )
  if (!row) return null
  return { photo: row.photo, sharedWith: row.photo.annotationId === null ? null : (row.sharedWith ?? []) }
}

export async function deleteOwnPhoto(
  organizationId: string,
  documentId: string,
  photoId: string,
  addedBy: string
): Promise<AnnotationPhotoRow | null> {
  const db = getDb()
  const [row] = await withTenant({ organizationId }, () =>
    db
      .delete(annotationPhotos)
      .where(
        and(
          eq(annotationPhotos.organizationId, organizationId),
          eq(annotationPhotos.documentId, documentId),
          eq(annotationPhotos.id, photoId),
          eq(annotationPhotos.addedBy, addedBy)
        )
      )
      .returning()
  )
  return row ?? null
}
