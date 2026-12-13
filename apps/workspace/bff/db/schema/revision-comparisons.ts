import { sql } from 'drizzle-orm'
import { boolean, check, foreignKey, index, integer, jsonb, pgTable, real, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core'
import { documentVersions } from './document-versions'
import { documents } from './documents'

export const COMPARISON_STATES = ['pending', 'aligned', 'failed'] as const
export type ComparisonState = (typeof COMPARISON_STATES)[number]

export const ALIGNED_BY = ['texts', 'same_page', 'points'] as const
export type AlignedBy = (typeof ALIGNED_BY)[number]

export interface ComparisonReason {
  reason: string
  side: 'older' | 'newer' | null
  count: number | null
}

export interface PickedPoints {
  older: [[number, number], [number, number]]
  newer: [[number, number], [number, number]]
}

/** What a new revision did at an annotation that asked for a change (ADR-0215). */
export interface ComparisonAnswer {
  annotationId: string
  state: 'changed_here' | 'no_change_here' | 'drawn_elsewhere' | 'not_found'
  placed: { page: number; x: number; y: number; w: number; h: number } | null
}

export interface ComparisonDeclared {
  box: { x: number; y: number; w: number; h: number }
  index: { before: string | null; after: string | null } | null
  lines: string[]
}

/** A page of a newer revision laid on the revision it replaces (ADR-0215). */
export const revisionComparisons = pgTable(
  'revision_comparisons',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id').notNull(),
    documentId: uuid('document_id').notNull(),
    versionId: uuid('version_id'),
    olderDocumentId: uuid('older_document_id').notNull(),
    olderVersionId: uuid('older_version_id'),
    revisionNumber: integer('revision_number'),
    page: integer('page').notNull(),
    olderPage: integer('older_page'),
    state: text('state').$type<ComparisonState>().notNull().default('pending'),
    reasons: jsonb('reasons').$type<ComparisonReason[]>().notNull().default([]),
    alignedBy: text('aligned_by').$type<AlignedBy>(),
    points: jsonb('points').$type<PickedPoints>(),
    pointsBy: text('points_by'),
    matrix: jsonb('matrix').$type<number[]>(),
    anchors: integer('anchors'),
    grid: text('grid').array().notNull().default(sql`'{}'::text[]`),
    maxDeviationMm: real('max_deviation_mm'),
    detectsFromMm: real('detects_from_mm'),
    scale: integer('scale'),
    titleBlockExcluded: boolean('title_block_excluded').notNull().default(false),
    notCompared: text('not_compared').array().notNull().default(sql`'{}'::text[]`),
    differences: integer('differences').notNull().default(0),
    leftOut: integer('left_out').notNull().default(0),
    answers: jsonb('answers').$type<ComparisonAnswer[]>().notNull().default([]),
    declared: jsonb('declared').$type<ComparisonDeclared>(),
    comparedAt: timestamp('compared_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    documentFk: foreignKey({
      name: 'revision_comparisons_document_fk',
      columns: [table.documentId, table.organizationId],
      foreignColumns: [documents.id, documents.organizationId],
    }).onDelete('cascade'),
    olderDocumentFk: foreignKey({
      name: 'revision_comparisons_older_document_fk',
      columns: [table.olderDocumentId, table.organizationId],
      foreignColumns: [documents.id, documents.organizationId],
    }).onDelete('cascade'),
    versionFk: foreignKey({
      name: 'revision_comparisons_version_fk',
      columns: [table.versionId],
      foreignColumns: [documentVersions.id],
    }).onDelete('cascade'),
    olderVersionFk: foreignKey({
      name: 'revision_comparisons_older_version_fk',
      columns: [table.olderVersionId],
      foreignColumns: [documentVersions.id],
    }).onDelete('cascade'),
    tenantKey: unique('revision_comparisons_tenant_key').on(table.id, table.organizationId),
    stateKnown: check('revision_comparisons_state_known', sql`${table.state} IN ('pending', 'aligned', 'failed')`),
    pagePositive: check('revision_comparisons_page_positive', sql`${table.page} >= 1`),
    olderPagePositive: check('revision_comparisons_older_page_positive', sql`${table.olderPage} IS NULL OR ${table.olderPage} >= 1`),
    alignedHow: check(
      'revision_comparisons_aligned_how',
      sql`${table.state} <> 'aligned' OR (${table.alignedBy} IS NOT NULL AND ${table.matrix} IS NOT NULL)`
    ),
    alignedByKnown: check(
      'revision_comparisons_aligned_by_known',
      sql`${table.alignedBy} IS NULL OR ${table.alignedBy} IN ('texts', 'same_page', 'points')`
    ),
    pointsComplete: check('revision_comparisons_points_complete', sql`(${table.points} IS NULL) = (${table.pointsBy} IS NULL)`),
    reasonsShape: check('revision_comparisons_reasons_shape', sql`jsonb_typeof(${table.reasons}) = 'array'`),
    answersShape: check('revision_comparisons_answers_shape', sql`jsonb_typeof(${table.answers}) = 'array'`),
    countsBounded: check('revision_comparisons_counts_bounded', sql`${table.differences} >= 0 AND ${table.leftOut} >= 0`),
    documentIdx: index('idx_revision_comparisons_document').on(table.organizationId, table.documentId),
  })
)
export type RevisionComparisonRow = typeof revisionComparisons.$inferSelect

export const BULK_GROUPS = ['all', 'area', 'kind'] as const
export type BulkGroup = (typeof BULK_GROUPS)[number]

/** "noted 10 in Unit 4 · 13 Jan": one person noting many changes at once, by area or by kind. */
export const annotationBulkNotes = pgTable(
  'annotation_bulk_notes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id').notNull(),
    documentId: uuid('document_id').notNull(),
    personId: text('person_id').notNull(),
    groupedBy: text('grouped_by').$type<BulkGroup>().notNull(),
    label: text('label'),
    noted: integer('noted').notNull(),
    skipped: integer('skipped').notNull().default(0),
    notedAt: timestamp('noted_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    documentFk: foreignKey({
      name: 'annotation_bulk_notes_document_fk',
      columns: [table.documentId, table.organizationId],
      foreignColumns: [documents.id, documents.organizationId],
    }).onDelete('cascade'),
    groupedByKnown: check('annotation_bulk_notes_grouped_by_known', sql`${table.groupedBy} IN ('all', 'area', 'kind')`),
    labelBounded: check(
      'annotation_bulk_notes_label_bounded',
      sql`${table.label} IS NULL OR char_length(btrim(${table.label})) BETWEEN 1 AND 60`
    ),
    labelWithGroup: check('annotation_bulk_notes_label_with_group', sql`(${table.groupedBy} = 'all') = (${table.label} IS NULL)`),
    counts: check('annotation_bulk_notes_counts', sql`${table.noted} >= 1 AND ${table.skipped} >= 0`),
    documentIdx: index('idx_annotation_bulk_notes_document').on(table.organizationId, table.documentId),
  })
)
export type AnnotationBulkNoteRow = typeof annotationBulkNotes.$inferSelect
