import { foreignKey, index, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import type { SitePhotoCheckerKind, SitePhotoVerdict } from '@/lib/annotations/site-photo-verdicts'
import { documentAnnotations } from './document-annotations'
import { documents } from './documents'

export const markSitePhotos = pgTable(
  'mark_site_photos',
  {
    annotationId: uuid('annotation_id').notNull(),
    photoDocumentId: uuid('photo_document_id').notNull(),
    organizationId: text('organization_id').notNull(),
    verdict: text('verdict').$type<SitePhotoVerdict>().notNull(),
    checkedBy: text('checked_by').notNull(),
    checkedByKind: text('checked_by_kind').$type<SitePhotoCheckerKind>().notNull(),
    checkedAt: timestamp('checked_at', { withTimezone: true }).notNull().defaultNow(),
    dismissedAt: timestamp('dismissed_at', { withTimezone: true }),
    dismissedBy: text('dismissed_by'),
  },
  (table) => [
    primaryKey({ name: 'mark_site_photos_pkey', columns: [table.annotationId, table.photoDocumentId] }),
    foreignKey({
      name: 'mark_site_photos_annotation_fkey',
      columns: [table.annotationId],
      foreignColumns: [documentAnnotations.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'mark_site_photos_photo_fkey',
      columns: [table.photoDocumentId],
      foreignColumns: [documents.id],
    }).onDelete('cascade'),
    index('mark_site_photos_photo_idx').on(table.organizationId, table.photoDocumentId),
  ]
)

export type MarkSitePhotoRow = typeof markSitePhotos.$inferSelect
