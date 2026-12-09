import { z } from 'zod'

/** Why a page of a new revision could not be laid on the one it replaces (ADR-0215). */
export const COMPARISON_REASONS = [
  'not_a_drawing',
  'page_missing',
  'scanned',
  'few_lines',
  'axes_unread',
  'page_size',
  'few_shared',
  'too_different',
  'points_apart',
  'older_missing',
  'unreadable',
] as const
export type ComparisonReasonCode = (typeof COMPARISON_REASONS)[number]

/** What a new revision did at an annotation that asked for a change. */
export const ANSWER_STATES = ['changed_here', 'no_change_here', 'drawn_elsewhere', 'not_found'] as const
export type AnswerState = (typeof ANSWER_STATES)[number]

const share = z.number().min(0).max(1)
const point = z.tuple([share, share])
const placeSchema = z.object({ page: z.number().int().min(1), x: share, y: share, w: share, h: share })

export const comparisonReasonSchema = z.object({
  reason: z.enum(COMPARISON_REASONS).catch('few_shared'),
  side: z.enum(['older', 'newer']).nullable(),
  count: z.number().int().nullable(),
})
export type ComparisonReasonView = z.infer<typeof comparisonReasonSchema>

export const comparisonViewSchema = z.object({
  id: z.string(),
  page: z.number().int(),
  state: z.enum(['pending', 'aligned', 'failed']),
  reasons: z.array(comparisonReasonSchema),
  alignedBy: z.enum(['texts', 'same_page', 'points']).nullable(),
  pickedBy: z.string().nullable(),
  matrix: z.array(z.number()).length(6).nullable(),
  anchors: z.number().int().nullable(),
  grid: z.array(z.string()),
  maxDeviationMm: z.number().nullable(),
  detectsFromMm: z.number().nullable(),
  scale: z.number().int().nullable(),
  titleBlockExcluded: z.boolean(),
  notCompared: z.array(z.string()),
  differences: z.number().int(),
  leftOut: z.number().int(),
  comparedAt: z.string().nullable(),
  olderDocumentId: z.string(),
  olderVersionId: z.string().nullable(),
})
export type ComparisonView = z.infer<typeof comparisonViewSchema>

export const answerViewSchema = z.object({
  annotationId: z.string(),
  state: z.enum(ANSWER_STATES),
  placed: placeSchema.nullable(),
})
export type AnswerView = z.infer<typeof answerViewSchema>

export const bulkNoteViewSchema = z.object({
  id: z.string(),
  personId: z.string(),
  groupedBy: z.enum(['all', 'area', 'kind']),
  label: z.string().nullable(),
  noted: z.number().int(),
  skipped: z.number().int(),
  notedAt: z.string(),
})
export type BulkNoteView = z.infer<typeof bulkNoteViewSchema>

/** The new revision itself, for the card's "In Revision 4, uploaded by Anna Berger · 15 Dec". */
export const revisionFactsSchema = z.object({
  number: z.number().int().nullable(),
  olderNumber: z.number().int().nullable(),
  uploadedBy: z.string().nullable(),
  uploadedByName: z.string().nullable(),
  uploadedAt: z.string().nullable(),
})
export type RevisionFactsView = z.infer<typeof revisionFactsSchema>

export const revisionChangesResponseSchema = z.object({
  comparisons: z.array(comparisonViewSchema),
  answers: z.array(answerViewSchema),
  revision: revisionFactsSchema.nullable(),
  bulkNotes: z.array(bulkNoteViewSchema),
})
export type RevisionChangesResponse = z.infer<typeof revisionChangesResponseSchema>

export const alignByPointsRequestSchema = z
  .object({
    page: z.number().int().min(1).max(12),
    older: z.tuple([point, point]),
    newer: z.tuple([point, point]),
  })
  .strict()
export type AlignByPointsRequest = z.input<typeof alignByPointsRequestSchema>

export const alignByPointsResponseSchema = z.object({ queued: z.boolean() })
export type AlignByPointsResponse = z.infer<typeof alignByPointsResponseSchema>

export const BULK_BY = ['area', 'kind'] as const
export type BulkBy = (typeof BULK_BY)[number]

export const bulkGroupSchema = z.object({ by: z.enum(BULK_BY), label: z.string().trim().min(1).max(60) }).strict()
export type BulkGroup = z.infer<typeof bulkGroupSchema>
