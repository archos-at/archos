import { z } from 'zod'

const SHORTEST_LONG_SIDE = 400
const LONGEST_LONG_SIDE = 4000

export const pagePictureParamsSchema = z.object({
  id: z.string().describe('The document id, from document-list or workspace-search.'),
  page: z.coerce.number().int().min(1).describe('The page, from 1.'),
})

export const pagePictureQuerySchema = z.object({
  longSide: z.coerce
    .number()
    .int()
    .min(SHORTEST_LONG_SIDE)
    .max(LONGEST_LONG_SIDE)
    .optional()
    .describe(`The picture’s longer side in pixels, ${SHORTEST_LONG_SIDE} to ${LONGEST_LONG_SIDE} (default 1600).`),
})
