import { z } from 'zod'
import { ALL_REQUIREMENT_MEASURES, REQUIREMENT_SUBJECTS } from '@/lib/base-knowledge/wire/requirement'

export const requirementCheckBodySchema = z
  .object({
    subject: z.enum(REQUIREMENT_SUBJECTS).describe('What is measured: a flight of stairs or a habitable room.'),
    items: z
      .array(
        z
          .object({
            label: z.string().trim().min(1).max(200).describe('What was measured, e.g. the room or the stair.'),
            readFrom: z.string().trim().min(1).max(500).describe('The document and the words or the dimension the values were read from.'),
            values: z
              .partialRecord(z.enum(ALL_REQUIREMENT_MEASURES), z.number().positive().max(100_000))
              .describe('The measured values. Leave one out that the document does not state: a slab level or a gross height is no clear height.'),
            case: z.string().trim().min(1).max(200).optional().describe('The kind it is, word for word as `requirement.statements[].case` names it; only when it is known.'),
          })
          .strict(),
      )
      .max(100)
      .default([])
      .describe('Empty reads the requirement alone.'),
  })
  .strict()
export type RequirementCheckBody = z.infer<typeof requirementCheckBodySchema>

export interface RequirementCheckView {
  requirement: {
    source: string
    clause: string
    statements: { case: string | null; clause: string; quote: string; force: 'required' | 'sufficient'; limits: string }[]
    exceptions: { clause: string; quote: string }[]
  } | null
  noVerdict: string | null
  items: { label: string; readFrom: string; status: 'pass' | 'fail' | 'undecidable'; reading: string }[]
}
