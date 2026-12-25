import 'server-only'
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { documentAnnotations } from '@/lib/db/schema/document-annotations'
import { documents } from '@/lib/db/schema/documents'
import { markSitePhotos } from '@/lib/db/schema/mark-site-photos'
import { withTenant } from '@/lib/db/tenant-context'
import { outsideHiddenFolders } from '@/lib/documents/repository'
import { documentVisibleTo, type DocumentReader } from '@/lib/documents/visibility'
import { READING_KEY } from '@/lib/files/state-mapping'
import type { AnnotationKind, AnnotationStatus } from './types'
import type { SitePhotoCheckerKind, SitePhotoVerdict } from './site-photo-verdicts'

export interface SitePhotoVerdictInput {
  annotationId: string
  verdict: SitePhotoVerdict
}

export interface StoreSitePhotoInput {
  organizationId: string
  photoDocumentId: string
  shown: readonly SitePhotoVerdictInput[]
  notShown: readonly string[]
  checkedBy: string
  checkedByKind: SitePhotoCheckerKind
}

export async function storeSitePhotoVerdicts(input: StoreSitePhotoInput): Promise<Date> {
  const { organizationId, photoDocumentId } = input
  const checkedAt = new Date()
  const db = getDb()
  await withTenant({ organizationId }, () =>
    db.transaction(async (tx) => {
      if (input.notShown.length > 0) {
        await tx
          .delete(markSitePhotos)
          .where(
            and(
              eq(markSitePhotos.organizationId, organizationId),
              eq(markSitePhotos.photoDocumentId, photoDocumentId),
              inArray(markSitePhotos.annotationId, [...input.notShown])
            )
          )
      }
      if (input.shown.length === 0) return
      await tx
        .insert(markSitePhotos)
        .values(
          input.shown.map(({ annotationId, verdict }) => ({
            annotationId,
            photoDocumentId,
            organizationId,
            verdict,
            checkedBy: input.checkedBy,
            checkedByKind: input.checkedByKind,
            checkedAt,
          }))
        )
        .onConflictDoUpdate({
          target: [markSitePhotos.annotationId, markSitePhotos.photoDocumentId],
          set: {
            verdict: sql`excluded.verdict`,
            checkedBy: sql`excluded.checked_by`,
            checkedByKind: sql`excluded.checked_by_kind`,
            checkedAt: sql`excluded.checked_at`,
          },
        })
    })
  )
  return checkedAt
}

export interface PhotoMarkRow {
  annotationId: string
  documentId: string
  documentName: string
  number: number
  kind: AnnotationKind
  body: string
  page: number
  status: AnnotationStatus
  verdict: SitePhotoVerdict
  checkedAt: Date
  dismissed: boolean
}

export interface PlanVisibility {
  reader: DocumentReader
  hiddenFolderIds: readonly string[]
}

export async function listPhotoMarks(
  organizationId: string,
  photoDocumentId: string,
  { reader, hiddenFolderIds }: PlanVisibility
): Promise<PhotoMarkRow[]> {
  const db = getDb()
  const rows = await withTenant({ organizationId }, () =>
    db
      .select({
        annotationId: documentAnnotations.id,
        documentId: documentAnnotations.documentId,
        documentName: sql<string>`coalesce(${documents.displayName}, ${documents.filename})`,
        number: documentAnnotations.number,
        kind: documentAnnotations.kind,
        body: documentAnnotations.body,
        page: documentAnnotations.page,
        status: documentAnnotations.status,
        verdict: markSitePhotos.verdict,
        checkedAt: markSitePhotos.checkedAt,
        dismissedAt: markSitePhotos.dismissedAt,
      })
      .from(markSitePhotos)
      .innerJoin(documentAnnotations, eq(documentAnnotations.id, markSitePhotos.annotationId))
      .innerJoin(documents, eq(documents.id, documentAnnotations.documentId))
      .where(
        and(
          eq(markSitePhotos.organizationId, organizationId),
          eq(markSitePhotos.photoDocumentId, photoDocumentId),
          eq(documents.lifecycle, 'active'),
          ...outsideHiddenFolders(hiddenFolderIds),
          documentVisibleTo(reader)
        )
      )
      .orderBy(desc(markSitePhotos.checkedAt), documentAnnotations.number)
  )
  return rows.map(({ dismissedAt, ...row }) => ({
    ...row,
    documentName: String(row.documentName),
    checkedAt: new Date(row.checkedAt),
    dismissed: dismissedAt !== null,
  }))
}

export async function marksWithSitePhotos(organizationId: string, annotationIds: readonly string[]): Promise<boolean> {
  if (annotationIds.length === 0) return false
  const db = getDb()
  const rows = await withTenant({ organizationId }, () =>
    db
      .select({ annotationId: markSitePhotos.annotationId })
      .from(markSitePhotos)
      .where(and(eq(markSitePhotos.organizationId, organizationId), inArray(markSitePhotos.annotationId, [...annotationIds])))
      .limit(1)
  )
  return rows.length > 0
}

export interface MarkSitePhotoRecord {
  annotationId: string
  photoDocumentId: string
  name: string
  verdict: SitePhotoVerdict
  checkedAt: Date
  takenAt: Date
  dismissed: boolean
}

const capturedAt = sql<string | null>`${documents.metadata} #>> ${'{' + READING_KEY + ',capture,capturedAt}'}::text[]`

export function photoTakenAt(captured: string | null, uploadedAt: Date): Date {
  const taken = captured ? new Date(captured) : null
  return taken && Number.isFinite(taken.getTime()) ? taken : uploadedAt
}

export async function listMarkSitePhotos(
  organizationId: string,
  annotationIds: readonly string[],
  { reader, hiddenFolderIds }: PlanVisibility
): Promise<MarkSitePhotoRecord[]> {
  if (annotationIds.length === 0) return []
  const db = getDb()
  const rows = await withTenant({ organizationId }, () =>
    db
      .select({
        annotationId: markSitePhotos.annotationId,
        photoDocumentId: markSitePhotos.photoDocumentId,
        name: sql<string>`coalesce(${documents.displayName}, ${documents.filename})`,
        verdict: markSitePhotos.verdict,
        checkedAt: markSitePhotos.checkedAt,
        dismissedAt: markSitePhotos.dismissedAt,
        capturedAt,
        uploadedAt: documents.createdAt,
      })
      .from(markSitePhotos)
      .innerJoin(documents, eq(documents.id, markSitePhotos.photoDocumentId))
      .where(
        and(
          eq(markSitePhotos.organizationId, organizationId),
          inArray(markSitePhotos.annotationId, [...annotationIds]),
          eq(documents.lifecycle, 'active'),
          ...outsideHiddenFolders(hiddenFolderIds),
          documentVisibleTo(reader)
        )
      )
      .orderBy(desc(markSitePhotos.checkedAt))
  )
  return rows.map(({ dismissedAt, capturedAt: captured, uploadedAt, ...row }) => ({
    ...row,
    name: String(row.name),
    checkedAt: new Date(row.checkedAt),
    takenAt: photoTakenAt(captured === null ? null : String(captured), new Date(uploadedAt)),
    dismissed: dismissedAt !== null,
  }))
}

export interface MarkSitePhotoKey {
  organizationId: string
  annotationId: string
  photoDocumentId: string
}

const keyOf = ({ organizationId, annotationId, photoDocumentId }: MarkSitePhotoKey) =>
  and(
    eq(markSitePhotos.organizationId, organizationId),
    eq(markSitePhotos.annotationId, annotationId),
    eq(markSitePhotos.photoDocumentId, photoDocumentId)
  )

export async function findMarkSitePhoto(
  key: MarkSitePhotoKey
): Promise<{ verdict: SitePhotoVerdict; dismissed: boolean } | null> {
  const db = getDb()
  const rows = await withTenant({ organizationId: key.organizationId }, () =>
    db
      .select({ verdict: markSitePhotos.verdict, dismissedAt: markSitePhotos.dismissedAt })
      .from(markSitePhotos)
      .where(keyOf(key))
      .limit(1)
  )
  const row = rows[0]
  return row ? { verdict: row.verdict, dismissed: row.dismissedAt !== null } : null
}

export async function dismissMarkSitePhoto(key: MarkSitePhotoKey, dismissedBy: string): Promise<void> {
  const db = getDb()
  await withTenant({ organizationId: key.organizationId }, () =>
    db
      .update(markSitePhotos)
      .set({ dismissedAt: new Date(), dismissedBy })
      .where(and(keyOf(key), isNull(markSitePhotos.dismissedAt)))
  )
}
