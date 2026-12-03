import { sql } from 'drizzle-orm'
import {
  doublePrecision,
  foreignKey,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import type { SymbolKindRole } from '@/lib/drawing-symbol-sorting/wire'
import { documents } from './documents'
import { documentVersions } from './document-versions'

export const drawingSymbolKinds = pgTable(
  'drawing_symbol_kinds',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id').notNull(),
    documentId: uuid('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    versionId: uuid('version_id').notNull(),
    page: integer('page').notNull(),
    position: integer('position').notNull(),
    name: text('name').notNull(),
    looks: text('looks').notNull(),
    role: text('role').$type<SymbolKindRole>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: 'drawing_symbol_kinds_version_fk',
      columns: [table.versionId, table.documentId],
      foreignColumns: [documentVersions.id, documentVersions.documentId],
    }).onDelete('cascade'),
    uniqueIndex('uniq_drawing_symbol_kinds_name').on(
      table.organizationId,
      table.versionId,
      table.page,
      sql`lower(${table.name})`
    ),
    uniqueIndex('uniq_drawing_symbol_kinds_position').on(table.organizationId, table.versionId, table.page, table.position),
    index('idx_drawing_symbol_kinds_document').on(table.documentId),
  ]
)

export const drawingSymbolGroups = pgTable(
  'drawing_symbol_groups',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id').notNull(),
    documentId: uuid('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    versionId: uuid('version_id').notNull(),
    page: integer('page').notNull(),
    position: integer('position').notNull(),
    fingerprint: text('fingerprint').notNull(),
    nothingShare: doublePrecision('nothing_share').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: 'drawing_symbol_groups_version_fk',
      columns: [table.versionId, table.documentId],
      foreignColumns: [documentVersions.id, documentVersions.documentId],
    }).onDelete('cascade'),
    uniqueIndex('uniq_drawing_symbol_groups_fingerprint').on(
      table.organizationId,
      table.versionId,
      table.page,
      table.fingerprint
    ),
    uniqueIndex('uniq_drawing_symbol_groups_position').on(table.organizationId, table.versionId, table.page, table.position),
    index('idx_drawing_symbol_groups_document').on(table.documentId),
  ]
)

export const drawingSymbolGroupKinds = pgTable(
  'drawing_symbol_group_kinds',
  {
    groupId: uuid('group_id')
      .notNull()
      .references(() => drawingSymbolGroups.id, { onDelete: 'cascade' }),
    kindId: uuid('kind_id')
      .notNull()
      .references(() => drawingSymbolKinds.id, { onDelete: 'cascade' }),
    organizationId: text('organization_id').notNull(),
    share: doublePrecision('share').notNull(),
  },
  (table) => [
    primaryKey({ name: 'drawing_symbol_group_kinds_pkey', columns: [table.groupId, table.kindId] }),
    index('idx_drawing_symbol_group_kinds_kind').on(table.kindId),
  ]
)

export type DrawingSymbolKindRow = typeof drawingSymbolKinds.$inferSelect
export type DrawingSymbolGroupRow = typeof drawingSymbolGroups.$inferSelect
