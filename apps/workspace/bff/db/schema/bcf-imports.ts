import { sql } from 'drizzle-orm'
import { check, foreignKey, index, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { documents } from './documents'

export const BCF_VERSIONS = ['2.0', '2.1', '3.0'] as const
export type BcfVersion = (typeof BCF_VERSIONS)[number]

export type BcfImportCounts = Record<string, number>

export const bcfImports = pgTable(
  'bcf_imports',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id').notNull(),
    documentId: uuid('document_id').notNull(),
    importedBy: text('imported_by').notNull(),
    importedAt: timestamp('imported_at', { withTimezone: true }).notNull().defaultNow(),
    filename: text('filename').notNull(),
    bcfVersion: text('bcf_version').$type<BcfVersion>(),
    counts: jsonb('counts').$type<BcfImportCounts>().notNull().default({}),
  },
  (table) => ({
    documentFk: foreignKey({
      name: 'bcf_imports_document_fk',
      columns: [table.documentId, table.organizationId],
      foreignColumns: [documents.id, documents.organizationId],
    }).onDelete('cascade'),
    filenameLength: check('bcf_imports_filename_length', sql`char_length(${table.filename}) BETWEEN 1 AND 255`),
    versionKnown: check('bcf_imports_version_known', sql`${table.bcfVersion} IS NULL OR ${table.bcfVersion} IN ('2.0', '2.1', '3.0')`),
    countsObject: check('bcf_imports_counts_object', sql`jsonb_typeof(${table.counts}) = 'object'`),
    documentIdx: index('idx_bcf_imports_document').on(table.organizationId, table.documentId, table.importedAt),
  })
)

export type BcfImportRow = typeof bcfImports.$inferSelect
