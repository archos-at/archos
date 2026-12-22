import { z } from 'zod'

const MAX_SHAPES = 1500
const MAX_POINTS = 500
const MAX_COMPOSITES = 200
const MAX_LAYERS = 60

const metres = z.number().finite()

/** A story as lines to draw, in metres. `odd` is an affected element that stands out from the others. */
export const cadPlanSchema = z.object({
  story: z.number().int().nullable(),
  storyName: z.string().max(200).nullable(),
  shapes: z
    .array(
      z.object({
        guid: z.string().max(36).nullable(),
        type: z.string().max(100),
        points: z.array(z.tuple([metres, metres])).min(1).max(MAX_POINTS),
        closed: z.boolean(),
        role: z.enum(['changed', 'odd', 'context']),
      })
    )
    .max(MAX_SHAPES),
})
export type CadPlan = z.infer<typeof cadPlanSchema>

export const cadCompositeSchema = z.object({
  thickness: metres,
  layers: z.array(z.object({ name: z.string().max(300), thickness: metres, core: z.boolean() })).max(MAX_LAYERS),
})
export type CadComposite = z.infer<typeof cadCompositeSchema>

export const cadCompositesSchema = z
  .record(z.string().max(300), cadCompositeSchema)
  .refine((composites) => Object.keys(composites).length <= MAX_COMPOSITES, `At most ${MAX_COMPOSITES} composites`)

export interface CadPicture {
  plan: CadPlan | null
  /** The wall, slab and roof builds the rows name, by that name. */
  composites: Record<string, CadComposite>
}

/** A drawing that cannot be read costs the drawing, never the answer it came with. */
export function pictureOf({ plan, composites }: { plan?: unknown; composites?: unknown }): CadPicture | null {
  const picture = { plan: cadPlanSchema.safeParse(plan).data ?? null, composites: cadCompositesSchema.safeParse(composites).data ?? {} }
  return picture.plan || Object.keys(picture.composites).length > 0 ? picture : null
}
