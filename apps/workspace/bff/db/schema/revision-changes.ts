import { sql } from 'drizzle-orm'
import { check, foreignKey, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { documentAnnotations } from './document-annotations'
import { revisionComparisons } from './revision-comparisons'

export const REVISION_CHANGE_KINDS = ['added', 'removed', 'changed', 'moved', 'markup'] as const
export type RevisionChangeKind = (typeof REVISION_CHANGE_KINDS)[number]

export const REVISION_CHANGE_GUARDS = ['fire_rating', 'level', 'dimension'] as const
export type RevisionChangeGuard = (typeof REVISION_CHANGE_GUARDS)[number]

export const MAX_CHANGES_PER_PAGE = 400

export const WORDS_BY = ['rule', 'model'] as const
export type WordsBy = (typeof WORDS_BY)[number]

export interface ShareBox {
  x: number
  y: number
  w: number
  h: number
}

export interface ChangedFigure {
  kind: 'changed' | 'added' | 'removed'
  before: string | null
  after: string | null
}

export interface ChangeMove {
  before?: ShareBox
  after?: ShareBox
  shift_mm: { x: number; y: number }
  shift_m: { x: number; y: number } | null
  scale: number | null
}

/** One change a newer Fassung made on one page pair, found once and kept, placed on both pages (ADR-0218). */
export const revisionChanges = pgTable(
  'revision_changes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id').notNull(),
    comparisonId: uuid('comparison_id').notNull(),
    foundAt: integer('found_at').notNull(),
    newerBox: jsonb('newer_box').$type<ShareBox>().notNull(),
    olderBox: jsonb('older_box').$type<ShareBox>(),
    kind: text('kind').$type<RevisionChangeKind>().notNull(),
    figures: jsonb('figures').$type<ChangedFigure[]>().notNull().default([]),
    guard: text('guard').$type<RevisionChangeGuard>(),
    area: text('area'),
    words: text('words').notNull(),
    wordsBy: text('words_by').$type<WordsBy>().notNull().default('rule'),
    move: jsonb('move').$type<ChangeMove>(),
    inkBefore: jsonb('ink_before').$type<number[][]>().notNull().default([]),
    annotationId: uuid('annotation_id'),
    declaredRow: integer('declared_row'),
    fromAnnotationId: uuid('from_annotation_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    comparisonFk: foreignKey({
      name: 'revision_changes_comparison_fk',
      columns: [table.comparisonId, table.organizationId],
      foreignColumns: [revisionComparisons.id, revisionComparisons.organizationId],
    }).onDelete('cascade'),
    annotationFk: foreignKey({
      name: 'revision_changes_annotation_fk',
      columns: [table.annotationId],
      foreignColumns: [documentAnnotations.id],
    }).onDelete('set null'),
    foundOnce: uniqueIndex('uniq_revision_changes_found').on(table.comparisonId, table.foundAt),
    migratedOnce: uniqueIndex('uniq_revision_changes_from_annotation')
      .on(table.fromAnnotationId)
      .where(sql`${table.fromAnnotationId} IS NOT NULL`),
    kindKnown: check('revision_changes_kind_known', sql`${table.kind} IN ('added', 'removed', 'changed', 'moved', 'markup')`),
    guardKnown: check(
      'revision_changes_guard_known',
      sql`${table.guard} IS NULL OR ${table.guard} IN ('fire_rating', 'level', 'dimension')`
    ),
    wordsByKnown: check('revision_changes_words_by_known', sql`${table.wordsBy} IN ('rule', 'model')`),
    wordsBounded: check('revision_changes_words_bounded', sql`char_length(${table.words}) BETWEEN 1 AND 400`),
    foundAtPositive: check('revision_changes_found_at_positive', sql`${table.foundAt} >= 0`),
    figuresShape: check('revision_changes_figures_shape', sql`jsonb_typeof(${table.figures}) = 'array'`),
    inkShape: check('revision_changes_ink_shape', sql`jsonb_typeof(${table.inkBefore}) = 'array'`),
    comparisonIdx: index('idx_revision_changes_comparison').on(table.organizationId, table.comparisonId),
  })
)
export type RevisionChangeRow = typeof revisionChanges.$inferSelect
export type NewRevisionChange = typeof revisionChanges.$inferInsert
