import { doublePrecision, foreignKey, index, integer, jsonb, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core'
import type { PageKind, PageValueSources, SheetView } from '@/lib/sheets/sheet-wire'
import { documents } from './documents'

export const documentPageMap = pgTable(
  'document_page_map',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id').notNull(),
    documentId: uuid('document_id').notNull(),
    page: integer('page').notNull(),
    kind: text('kind').$type<PageKind>(),
    view: text('view').$type<SheetView>(),
    storey: text('storey'),
    titleBlockX: doublePrecision('title_block_x'),
    titleBlockY: doublePrecision('title_block_y'),
    titleBlockW: doublePrecision('title_block_w'),
    titleBlockH: doublePrecision('title_block_h'),
    drawingNumber: text('drawing_number'),
    revisionIndex: text('revision_index'),
    scale: text('scale'),
    sources: jsonb('sources').$type<PageValueSources>().notNull().default({}),
    model: text('model').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    documentFk: foreignKey({
      name: 'document_page_map_document_fkey',
      columns: [table.documentId, table.organizationId],
      foreignColumns: [documents.id, documents.organizationId],
    }).onDelete('cascade'),
    pageKey: unique('document_page_map_page_key').on(table.documentId, table.page),
    organizationDocumentIdx: index('document_page_map_organization_document_idx').on(
      table.organizationId,
      table.documentId
    ),
  })
)

export type DocumentPageMapRow = typeof documentPageMap.$inferSelect
export type NewDocumentPageMapRow = typeof documentPageMap.$inferInsert
