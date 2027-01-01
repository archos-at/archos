import { z } from 'zod'

const marks = z.record(z.string(), z.string().max(64))

/** The steps of a change on the undo list of the CAD program, with short marks of what its elements were before and after it. */
export const cadTrailSchema = z.object({ name: z.string().max(400), steps: z.array(z.string().max(1000)).max(1000), below: z.string().max(1000).default(''), before: marks, after: marks })
export type CadTrail = z.infer<typeof cadTrailSchema>
/** A change stands on the undo list of the one running program that made it, whoever else has the project open. */
export type StoredTrail = CadTrail & { appliedIn?: string }

export const cadUndoneSchema = z.object({
  takenBack: z.boolean(),
  why: z.enum(['not_last', 'differs']).nullable(),
  elements: z.array(z.string()),
})
export type CadUndone = z.infer<typeof cadUndoneSchema>
