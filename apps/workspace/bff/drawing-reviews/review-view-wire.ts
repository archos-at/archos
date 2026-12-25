import { z } from 'zod'
import { personInkSchema } from '@/lib/person-inks/wire'
import { REVIEW_RESPONSES, REVIEW_ROLES } from './roles'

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
