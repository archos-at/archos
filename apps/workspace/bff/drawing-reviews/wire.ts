import { z } from 'zod'
import { personInkSchema } from '@/lib/person-inks/wire'
import { bulkGroupSchema, bulkNoteViewSchema } from './changes-wire'

/** What a person does in a review round: checks the sheet, draws it, owes a response to the revision, or only follows. */
export const REVIEW_ROLES = ['reviews', 'drafts', 'responds', 'follows'] as const
export type ReviewRole = (typeof REVIEW_ROLES)[number]

/** A response to a revision, as an external party gives it. */
export const REVIEW_RESPONSES = ['no_comments', 'comments_proceed', 'comments_revise'] as const
export type ReviewResponse = (typeof REVIEW_RESPONSES)[number]

const calendarDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
export const PERSON_LABEL_MAX = 40
const label = z.string().trim().min(1).max(PERSON_LABEL_MAX)

export const reviewPersonInputSchema = z
  .object({
    personId: z.string().trim().min(1).max(128),
    role: z.enum(REVIEW_ROLES),
    label: label.nullable().optional(),
  })
  .strict()
export type ReviewPersonInput = z.infer<typeof reviewPersonInputSchema>

export const startReviewRequestSchema = z
  .object({
    dueOn: calendarDay.nullable().optional(),
    note: z.string().trim().min(1).max(2000).nullable().optional(),
    people: z.array(reviewPersonInputSchema).max(40).default([]),
  })
  .strict()
export type StartReviewRequest = z.input<typeof startReviewRequestSchema>

export const updateReviewRequestSchema = z
  .object({
    dueOn: calendarDay.nullable().optional(),
    note: z.string().trim().min(1).max(2000).nullable().optional(),
    people: z.array(reviewPersonInputSchema).max(40).optional(),
    close: z.literal(true).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'nothing to change')
export type UpdateReviewRequest = z.input<typeof updateReviewRequestSchema>

export const reviewResponseRequestSchema = z
  .object({ response: z.enum(REVIEW_RESPONSES), note: z.string().trim().min(1).max(2000).nullable().optional() })
  .strict()
export type ReviewResponseRequest = z.input<typeof reviewResponseRequestSchema>

export const reviewPersonViewSchema = z.object({
  personId: z.string(),
  name: z.string(),
  role: z.enum(REVIEW_ROLES),
  label: z.string().nullable(),
  external: z.boolean(),
  response: z.enum(REVIEW_RESPONSES).nullable(),
  responseNote: z.string().nullable(),
  respondedAt: z.string().nullable(),
  ink: personInkSchema.nullable().optional(),
})
export type ReviewPersonView = z.infer<typeof reviewPersonViewSchema>

export const reviewViewSchema = z.object({
  id: z.string(),
  documentId: z.string(),
  revisionNumber: z.number().int().nullable(),
  dueOn: z.string().nullable(),
  note: z.string().nullable().default(null),
  startedBy: z.string(),
  startedAt: z.string(),
  closedAt: z.string().nullable(),
  people: z.array(reviewPersonViewSchema),
})
export type ReviewView = z.infer<typeof reviewViewSchema>

export const documentReviewResponseSchema = z.object({
  review: reviewViewSchema.nullable(),
  previousVisitAt: z.string().nullable(),
})
export type DocumentReviewResponse = z.infer<typeof documentReviewResponseSchema>

export const sendDoneRequestSchema = z.object({ to: z.string().trim().min(1).max(128) }).strict()
export type SendDoneRequest = z.input<typeof sendDoneRequestSchema>

export const noteChangesRequestSchema = z
  .object({
    annotationIds: z.array(z.guid()).min(1).max(500),
    bulk: z.boolean().default(false),
    /** Noting a whole area or kind at once is kept as one record: "noted 10 in Unit 4 · 13 Jan" (ADR-0215). */
    group: bulkGroupSchema.optional(),
  })
  .strict()
export type NoteChangesRequest = z.input<typeof noteChangesRequestSchema>

export const noteChangesResponseSchema = z.object({
  noted: z.array(z.string()),
  needsALook: z.array(z.string()),
  bulkNote: bulkNoteViewSchema.nullable().default(null),
})
export type NoteChangesResponse = z.infer<typeof noteChangesResponseSchema>

export const isGuestId = (personId: string): boolean => personId.startsWith('guest_')
