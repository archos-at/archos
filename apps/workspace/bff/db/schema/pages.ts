import { check, foreignKey, index, jsonb, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import type { PageHold } from '@/lib/pages/page-wire'
import { documents } from './documents'

export const pages = pgTable(
  'pages',
  {
    documentId: uuid('document_id').primaryKey(),
    organizationId: text('organization_id').notNull(),
    parentDocumentId: uuid('parent_document_id'),
    settlesAt: timestamp('settles_at', { withTimezone: true }),
    held: jsonb('held').$type<PageHold[] | null>(),
    icon: text('icon'),
    editedBy: text('edited_by').notNull(),
    editedAt: timestamp('edited_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    documentFk: foreignKey({ name: 'pages_document_fk', columns: [table.documentId], foreignColumns: [documents.id] }).onDelete('cascade'),
    parentFk: foreignKey({ name: 'pages_parent_fk', columns: [table.parentDocumentId], foreignColumns: [documents.id] }).onDelete('set null'),
    notItsOwnParent: check('pages_not_its_own_parent', sql`${table.parentDocumentId} IS DISTINCT FROM ${table.documentId}`),
    heldDoesNotSettle: check('pages_held_does_not_settle', sql`${table.held} IS NULL OR ${table.settlesAt} IS NULL`),
    iconIsShort: check('pages_icon_is_short', sql`${table.icon} IS NULL OR char_length(${table.icon}) BETWEEN 1 AND 32`),
    organizationIdx: index('idx_pages_organization_id').on(table.organizationId),
    parentIdx: index('idx_pages_parent').on(table.parentDocumentId).where(sql`${table.parentDocumentId} IS NOT NULL`),
    settlesIdx: index('idx_pages_settles_at').on(table.settlesAt).where(sql`${table.settlesAt} IS NOT NULL`),
  }),
)

export type PageRow = typeof pages.$inferSelect

export const pageLinks = pgTable(
  'page_links',
  {
    sourceDocumentId: uuid('source_document_id').notNull(),
    targetDocumentId: uuid('target_document_id').notNull(),
    organizationId: text('organization_id').notNull(),
  },
  (table) => ({
    pk: primaryKey({ name: 'page_links_pk', columns: [table.sourceDocumentId, table.targetDocumentId] }),
    sourceFk: foreignKey({ name: 'page_links_source_fk', columns: [table.sourceDocumentId], foreignColumns: [documents.id] }).onDelete('cascade'),
    targetFk: foreignKey({ name: 'page_links_target_fk', columns: [table.targetDocumentId], foreignColumns: [documents.id] }).onDelete('cascade'),
    targetIdx: index('idx_page_links_target').on(table.targetDocumentId),
    organizationIdx: index('idx_page_links_organization_id').on(table.organizationId),
  }),
)
