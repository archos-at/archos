import { inArray, sql } from 'drizzle-orm'
import { check, foreignKey, index, integer, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { documents } from './documents'

/** The highest number a document's Anmerkungen reached, written before any of them is removed. */
export const annotationNumberFloors = pgTable(
  'annotation_number_floors',
  {
    documentId: uuid('document_id').primaryKey(),
    organizationId: text('organization_id').notNull(),
    floor: integer('floor').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    documentFk: foreignKey({
      name: 'annotation_number_floors_document_fk',
      columns: [table.documentId, table.organizationId],
      foreignColumns: [documents.id, documents.organizationId],
    }).onDelete('cascade'),
    floorPositive: check('annotation_number_floors_floor_positive', sql`${table.floor} >= 0`),
    organizationIdx: index('idx_annotation_number_floors_org').on(table.organizationId),
  })
)
export type AnnotationNumberFloorRow = typeof annotationNumberFloors.$inferSelect

/** The highest floor kept for any of these documents, as a subquery to compare with their own highest number. */
export const floorOf = (documentIds: readonly string[]) =>
  sql`SELECT max(${annotationNumberFloors.floor}) FROM ${annotationNumberFloors} WHERE ${inArray(annotationNumberFloors.documentId, [...documentIds])}`
