import { z } from 'zod'

const text = (max: number) => z.string().trim().min(1).max(max)

export const newCompositeSchema = z.strictObject({
  name: text(100).describe('Its name, after the pattern of the names around it: `EW 25 brick + 23 EPS` beside `EW 25 brick + 18 EPS`.'),
  like: text(100).describe('The composite it starts from, by its name. It stays as it is.'),
  layers: z
    .array(
      z.strictObject({
        name: text(200).describe('The layer, as `view: overview` names it.'),
        at: z.number().int().min(1).max(60).optional().describe('Its place from the outside, counted from 1, only where the composite has the same layer more than once.'),
        thickness: z.number().positive().max(3).describe('Its new thickness in metres.'),
      })
    )
    .min(1)
    .max(20)
    .describe('The layers that get another thickness. All others stay.'),
})

export const compositeLayersSchema = z.record(z.string(), z.array(z.object({ name: z.string(), thickness: z.number() })))
export type CadCompositeLayers = z.infer<typeof compositeLayersSchema>
