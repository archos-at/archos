import { z } from 'zod'
import { calendarDaySchema } from '@/lib/calendar-day'
import { bulkGroupSchema, bulkNoteViewSchema } from './changes-wire'
import { REVIEW_RESPONSES, REVIEW_ROLES } from './roles'
import { reviewViewSchema } from './review-view-wire'

export { reviewPersonViewSchema, reviewViewSchema, type ReviewPersonView, type ReviewView } from './review-view-wire'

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
    dueOn: calendarDaySchema.nullable().optional(),
    note: z.string().trim().min(1).max(2000).nullable().optional(),
    people: z.array(reviewPersonInputSchema).max(40).default([]),
  })
  .strict()
export type StartReviewRequest = z.input<typeof startReviewRequestSchema>

export const updateReviewRequestSchema = z
  .object({
    dueOn: calendarDaySchema.nullable().optional(),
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
    /** Noting a whole area or kind at once is kept as one record: "noted 10 in Unit 4 · 13 Jan" (ADR-0218). */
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
