import { z } from 'zod'
import { ANNOTATION_KINDS } from './types'

export const annotationRecheckBodySchema = z
  .object({
    older: z
      .guid()
      .describe(
        'The document id of the older revision whose open marks are rechecked on this one; files-browse `how: "revisions"` lists a document’s revisions.',
      ),
  })
  .strict()

export const RECHECK_VERDICTS = ['fixed', 'still', 'changed', 'gone'] as const
export type RecheckVerdict = (typeof RECHECK_VERDICTS)[number]

export const RECHECK_REASONS = ['not_a_drawing', 'page_missing', 'not_aligned', 'too_many_pages'] as const
export type RecheckReason = (typeof RECHECK_REASONS)[number]

const share = z.number().min(0).max(1)
const placeSchema = z.object({ page: z.number().int().min(1), x: share, y: share, w: share, h: share })
export type RecheckPlace = z.infer<typeof placeSchema>

export const backendRecheckSchema = z.object({
  marks: z.array(
    z.object({
      id: z.string(),
      placed: placeSchema.nullable(),
      changed: z.boolean(),
      verdict: z.enum(RECHECK_VERDICTS).nullable(),
      sure: share.nullable(),
      method: z.enum(['geometry', 'decision']),
      reason: z.enum(RECHECK_REASONS).nullable().catch(null),
    }),
  ),
  withheld: z.boolean(),
})

export const recheckedMarkSchema = z.object({
  annotationId: z.string(),
  number: z.number().int(),
  kind: z.enum(ANNOTATION_KINDS),
  body: z.string(),
  page: z.number().int(),
  place: z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() }),
  placed: placeSchema.nullable(),
  changed: z.boolean(),
  verdict: z.enum(RECHECK_VERDICTS).nullable(),
  sure: share.nullable(),
  method: z.enum(['geometry', 'decision']),
  reason: z.enum(RECHECK_REASONS).nullable(),
  canCarry: z.boolean(),
  canEdit: z.boolean(),
})
export type RecheckedMark = z.infer<typeof recheckedMarkSchema>

export const annotationRecheckResponseSchema = z.object({
  olderId: z.string(),
  olderName: z.string(),
  newerId: z.string(),
  marks: z.array(recheckedMarkSchema),
  withheld: z.boolean(),
})
export type AnnotationRecheckResponse = z.infer<typeof annotationRecheckResponseSchema>
