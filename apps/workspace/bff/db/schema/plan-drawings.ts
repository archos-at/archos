import { sql } from 'drizzle-orm'
import { check, foreignKey, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid, type AnyPgColumn } from 'drizzle-orm/pg-core'
import type { DrawingAuthor, DrawingForm, StoredElement } from '@/lib/plan-drawings/wire'
import { documents } from './documents'
import { documentVersions } from './document-versions'

export const planDrawings = pgTable(
  'plan_drawings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id').notNull(),
    documentId: uuid('document_id').notNull(),
    versionId: uuid('version_id').notNull(),
    page: integer('page').notNull(),
    form: text('form').$type<DrawingForm>().notNull(),
    elements: jsonb('elements').$type<StoredElement[]>().notNull(),
    title: text('title'),
    authorKind: text('author_kind').$type<DrawingAuthor>().notNull(),
    createdBy: text('created_by').notNull(),
    copiedFromId: uuid('copied_from_id'),
    revision: integer('revision').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: 'plan_drawings_document_fk',
      columns: [table.documentId, table.organizationId],
      foreignColumns: [documents.id, documents.organizationId],
    }).onDelete('cascade'),
    foreignKey({
      name: 'plan_drawings_version_fk',
      columns: [table.versionId, table.documentId],
      foreignColumns: [documentVersions.id, documentVersions.documentId],
    }).onDelete('cascade'),
    foreignKey({
      name: 'plan_drawings_copied_from_fk',
      columns: [table.copiedFromId],
      foreignColumns: [table.id as AnyPgColumn],
    }).onDelete('set null'),
    check('plan_drawings_form_known', sql`${table.form} IN ('scene', 'skeleton')`),
    check('plan_drawings_author_known', sql`${table.authorKind} IN ('person', 'agent')`),
    check('plan_drawings_page_positive', sql`${table.page} BETWEEN 1 AND 100000`),
    check('plan_drawings_title_bounded', sql`char_length(${table.title}) <= 120`),
    check('plan_drawings_elements_listed', sql`jsonb_typeof(${table.elements}) = 'array' AND jsonb_array_length(${table.elements}) BETWEEN 1 AND 5000`),
    index('idx_plan_drawings_version').on(table.organizationId, table.versionId, table.page),
    index('idx_plan_drawings_document').on(table.documentId),
    uniqueIndex('uniq_plan_drawings_copy').on(table.versionId, table.copiedFromId).where(sql`${table.copiedFromId} IS NOT NULL`),
  ]
)

export type PlanDrawingRow = typeof planDrawings.$inferSelect
export type NewPlanDrawingRow = typeof planDrawings.$inferInsert
