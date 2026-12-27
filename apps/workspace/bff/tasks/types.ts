import { z } from 'zod'
import { TASK_REVIEWS } from '@/lib/db/schema/task-model'

export const REVIEW_REASON_MAX_CHARS = 1000

export const reviewTaskSchema = z.object({
  decision: z.enum(TASK_REVIEWS),
  reason: z.string().trim().max(REVIEW_REASON_MAX_CHARS).optional(),
})

export const appReviewTaskSchema = reviewTaskSchema.extend({
  release: z.boolean().optional(),
  intoProjectFiles: z.boolean().optional(),
})
export type ReviewTaskInput = z.infer<typeof appReviewTaskSchema>
