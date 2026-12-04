import { sql } from 'drizzle-orm'
import { check, foreignKey, index, integer, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { ANNOTATION_PHOTO_TYPES, MAX_ANNOTATION_PHOTO_BYTES, MAX_ANNOTATION_THUMBNAIL_BYTES, type AnnotationPhotoType } from '@/lib/annotation-photos/wire'
import { documentAnnotationReplies, documentAnnotations } from './document-annotations'
import { documents } from './documents'

const list = (values: readonly string[]) => sql.raw(values.map((value) => `'${value}'`).join(', '))

/** How the bytes were admitted: an office member's upload by type and size, bytes from a guest by a clean malware scan (ADR-0157). */
export const PHOTO_SCANS = ['not_required', 'clean'] as const
export type PhotoScan = (typeof PHOTO_SCANS)[number]

/** A photo on an annotation or a reply (ADR-0211); a draft of its adder until `annotationId` is set. */
export const annotationPhotos = pgTable(
  'annotation_photos',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id').notNull(),
    documentId: uuid('document_id').notNull(),
    annotationId: uuid('annotation_id'),
    replyId: uuid('reply_id'),
    addedBy: text('added_by').notNull(),
    addedAt: timestamp('added_at', { withTimezone: true }).notNull().defaultNow(),
    attachedAt: timestamp('attached_at', { withTimezone: true }),
    bucket: text('bucket').notNull(),
    storageKey: text('storage_key').notNull(),
    contentType: text('content_type').$type<AnnotationPhotoType>().notNull(),
    bytes: integer('bytes').notNull(),
    thumbnailKey: text('thumbnail_key'),
    thumbnailContentType: text('thumbnail_content_type').$type<AnnotationPhotoType>(),
    thumbnailBytes: integer('thumbnail_bytes'),
    scan: text('scan').$type<PhotoScan>().notNull(),
    scanEngine: text('scan_engine'),
  },
  (table) => ({
    documentFk: foreignKey({
      name: 'annotation_photos_document_fk',
      columns: [table.documentId, table.organizationId],
      foreignColumns: [documents.id, documents.organizationId],
    }).onDelete('cascade'),
    annotationFk: foreignKey({
      name: 'annotation_photos_annotation_fk',
      columns: [table.annotationId],
      foreignColumns: [documentAnnotations.id],
    }).onDelete('cascade'),
    replyFk: foreignKey({
      name: 'annotation_photos_reply_fk',
      columns: [table.replyId],
      foreignColumns: [documentAnnotationReplies.id],
    }).onDelete('cascade'),
    replyOnAnnotation: check('annotation_photos_reply_on_annotation', sql`${table.replyId} IS NULL OR ${table.annotationId} IS NOT NULL`),
    attachedComplete: check('annotation_photos_attached_complete', sql`(${table.annotationId} IS NULL) = (${table.attachedAt} IS NULL)`),
    contentTypeKnown: check('annotation_photos_content_type_known', sql`${table.contentType} IN (${list(ANNOTATION_PHOTO_TYPES)})`),
    bytesBounded: check(
      'annotation_photos_bytes_bounded',
      sql`${table.bytes} BETWEEN 1 AND ${sql.raw(String(MAX_ANNOTATION_PHOTO_BYTES))}`
    ),
    thumbnailComplete: check(
      'annotation_photos_thumbnail_complete',
      sql`(${table.thumbnailKey} IS NULL) = (${table.thumbnailContentType} IS NULL) AND (${table.thumbnailKey} IS NULL) = (${table.thumbnailBytes} IS NULL)`
    ),
    thumbnailTypeKnown: check(
      'annotation_photos_thumbnail_type_known',
      sql`${table.thumbnailContentType} IS NULL OR ${table.thumbnailContentType} IN (${list(ANNOTATION_PHOTO_TYPES)})`
    ),
    thumbnailBounded: check(
      'annotation_photos_thumbnail_bounded',
      sql`${table.thumbnailBytes} IS NULL OR ${table.thumbnailBytes} BETWEEN 1 AND ${sql.raw(String(MAX_ANNOTATION_THUMBNAIL_BYTES))}`
    ),
    scanKnown: check('annotation_photos_scan_known', sql`${table.scan} IN (${list(PHOTO_SCANS)})`),
    outsideScanned: check('annotation_photos_outside_scanned', sql`left(${table.addedBy}, 6) <> 'guest_' OR ${table.scan} = 'clean'`),
    annotationIdx: index('idx_annotation_photos_annotation')
      .on(table.organizationId, table.annotationId, table.addedAt)
      .where(sql`${table.annotationId} IS NOT NULL`),
    draftsIdx: index('idx_annotation_photos_drafts').on(table.documentId, table.addedBy).where(sql`${table.annotationId} IS NULL`),
    replyIdx: index('idx_annotation_photos_reply').on(table.replyId).where(sql`${table.replyId} IS NOT NULL`),
  })
)

export type AnnotationPhotoRow = typeof annotationPhotos.$inferSelect
export type NewAnnotationPhotoRow = typeof annotationPhotos.$inferInsert
