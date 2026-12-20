import { z } from 'zod'
import { proposedChangeViewSchema } from './types'

export const APPLY_MANY_LIMIT = 50

export const applyManyRequestSchema = z
  .object({
    proposalIds: z
      .array(z.string().uuid())
      .min(1)
      .max(APPLY_MANY_LIMIT)
      .describe('The proposals to apply, each as it stands, in this order; one refused does not stop the rest.'),
  })
  .strict()

export type ApplyManyRequest = z.infer<typeof applyManyRequestSchema>

const appliedSchema = z.object({ id: z.string(), proposal: proposedChangeViewSchema })
const refusedSchema = z.object({ id: z.string(), error: z.string(), code: z.string() })

export const applyManyResponseSchema = z.object({ results: z.array(z.union([appliedSchema, refusedSchema])) })

export type ApplyManyResponse = z.infer<typeof applyManyResponseSchema>
