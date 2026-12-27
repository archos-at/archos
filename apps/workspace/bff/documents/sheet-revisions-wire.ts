import { z } from 'zod'
import { pageQueryShape } from '@/lib/api/offset-page'
import { reviewViewSchema } from '@/lib/drawing-reviews/review-view-wire'

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

export const titleBlockReadingSchema = z.object({
  code: z.string().nullable(),
  issuedOn: day.nullable(),
})
export type TitleBlockReading = z.infer<typeof titleBlockReadingSchema>

export const revisionReviewStateSchema = z.object({
  id: z.string(),
  dueOn: day.nullable(),
  closedAt: z.string().nullable(),
})
export type RevisionReviewState = z.infer<typeof revisionReviewStateSchema>

export const revisionBroughtSchema = z.object({
  changes: z.number().int().min(0),
  correctionsDone: z.number().int().min(0),
})
export type RevisionBrought = z.infer<typeof revisionBroughtSchema>

export const sheetRevisionSchema = z.object({
  versionId: z.string(),
  number: z.number().int().min(1),
  current: z.boolean(),
  titleBlock: titleBlockReadingSchema,
  uploadedBy: z.string(),
  uploadedByName: z.string().nullable(),
  uploadedAt: z.string(),
  /** When it became the current Fassung (published), else when it was uploaded. */
  currentFrom: z.string(),
  note: z.string().nullable(),
  review: revisionReviewStateSchema.nullable(),
  brought: revisionBroughtSchema,
})
export type SheetRevision = z.infer<typeof sheetRevisionSchema>

export const sheetRevisionsQuerySchema = z.object({ ...pageQueryShape }).strict()
export type SheetRevisionsQuery = z.infer<typeof sheetRevisionsQuerySchema>

export const sheetRevisionsResponseSchema = z.object({
  documentId: z.string(),
  revisions: z.array(sheetRevisionSchema),
  nextCursor: z.string().nullable(),
})
export type SheetRevisionsResponse = z.infer<typeof sheetRevisionsResponseSchema>

export const REVISION_ITEM_STATES = ['open', 'closed'] as const
export type RevisionItemState = (typeof REVISION_ITEM_STATES)[number]

export const revisionItemSchema = z.object({
  annotationId: z.string(),
  number: z.number().int(),
  state: z.enum(REVISION_ITEM_STATES),
  closedHow: z.enum(['resolved', 'dismissed']).nullable(),
  closedInRevision: z.number().int().nullable(),
})
export type RevisionItem = z.infer<typeof revisionItemSchema>

export const sheetRevisionViewSchema = z.object({
  documentId: z.string(),
  revision: sheetRevisionSchema,
  currentNumber: z.number().int().nullable(),
  /** When the next revision replaced this one; null for the current revision. */
  replacedAt: z.string().nullable(),
  /** The moment its items stand as of: when the revision after it was replaced in turn; null means now. */
  asOf: z.string().nullable(),
  review: reviewViewSchema.nullable(),
  items: z.array(revisionItemSchema),
})
export type SheetRevisionView = z.infer<typeof sheetRevisionViewSchema>

export const OLDER_TITLE_BLOCK_REASON = 'older_title_block'

export const olderTitleBlockSchema = z.object({
  reason: z.literal(OLDER_TITLE_BLOCK_REASON),
  file: titleBlockReadingSchema,
  current: titleBlockReadingSchema.extend({ number: z.number().int().nullable() }),
})
export type OlderTitleBlock = z.infer<typeof olderTitleBlockSchema>

export const OLDER_REVISION_CHOICES = ['warn', 'accept'] as const
export type OlderRevisionChoice = (typeof OLDER_REVISION_CHOICES)[number]

export const nextRevisionUploadedSchema = z.object({
  documentId: z.string(),
  unchanged: z.boolean(),
  revision: sheetRevisionSchema.nullable(),
  staleDraft: z.object({ versionId: z.string(), versionNumber: z.number().int() }).nullable().optional(),
})
export type NextRevisionUploaded = z.infer<typeof nextRevisionUploadedSchema>
