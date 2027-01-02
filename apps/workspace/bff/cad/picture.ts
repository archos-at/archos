import { z } from 'zod'
import type { CadLeftBehind } from './left-behind'

const MAX_SHAPES = 1500
const MAX_POINTS = 500
const MAX_COMPOSITES = 200
const MAX_LAYERS = 60
const MAX_STORIES_BELOW = 60
const MAX_OUTLINES = 8
const MAX_FURTHER_PLANS = 200
const MAX_UNLIKE = 5000
const MAX_FIELDS = 200
const MAX_CARRIED = 10
const MAX_IDENTIFIED = 5000
const MAX_IDENTITY_VALUES = 20

const metres = z.number().finite()
const outline = z.array(z.tuple([metres, metres]).readonly()).min(1).max(MAX_POINTS).readonly()

export const cadPlanSchema = z.object({
  story: z.number().int().nullable(),
  storyName: z.string().max(200).nullable(),
  shapes: z
    .array(
      z.object({
        guid: z.string().max(36).nullable(),
        type: z.string().max(100),
        points: outline,
        closed: z.boolean(),
        role: z.enum(['changed', 'context', 'left']),
        leftBy: z.string().max(36).optional(),
        color: z.string().regex(/^#[0-9a-f]{6}$/i).optional(),
        name: z.string().max(300).nullish(),
        base: metres.optional(),
        height: metres.optional(),
        was: z.object({ base: metres, height: metres }).optional(),
      })
    )
    .max(MAX_SHAPES),
  elevation: metres.optional(),
  height: metres.optional(),
  below: z
    .array(z.object({ base: metres, height: metres, outlines: z.array(outline).max(MAX_OUTLINES) }))
    .max(MAX_STORIES_BELOW)
    .optional(),
})
export type CadPlan = z.infer<typeof cadPlanSchema>

export const cadCompositeSchema = z.object({
  thickness: metres,
  layers: z.array(z.object({ name: z.string().max(300), thickness: metres, core: z.boolean() })).max(MAX_LAYERS),
  isNew: z.boolean().optional(),
})
export type CadComposite = z.infer<typeof cadCompositeSchema>

export const cadCompositesSchema = z
  .record(z.string().max(300), cadCompositeSchema)
  .refine((composites) => Object.keys(composites).length <= MAX_COMPOSITES, `At most ${MAX_COMPOSITES} composites`)

export const compositeLayersSchema = z.record(z.string(), z.array(z.object({ name: z.string(), thickness: z.number() })))

const cadFieldsSchema = z
  .record(z.string().max(300), z.object({ name: z.string().max(300), measure: z.enum(['length', 'area', 'volume', 'angle']).nullable() }))
  .refine((fields) => Object.keys(fields).length <= MAX_FIELDS, `At most ${MAX_FIELDS} fields`)
export type CadFields = z.infer<typeof cadFieldsSchema>

const cadCarriedSchema = z.array(z.object({ type: z.string().max(100), count: z.number().int().positive() })).max(MAX_CARRIED)
export type CadCarried = z.infer<typeof cadCarriedSchema>

const cadIdentitiesSchema = z
  .record(
    z.string().max(36),
    z
      .record(z.string().max(300), z.string().max(400))
      .refine((values) => Object.keys(values).length <= MAX_IDENTITY_VALUES, `At most ${MAX_IDENTITY_VALUES} values of one element`)
  )
  .refine((elements) => Object.keys(elements).length <= MAX_IDENTIFIED, `At most ${MAX_IDENTIFIED} elements`)
export type CadIdentities = z.infer<typeof cadIdentitiesSchema>

const cadValuesReadSchema = z
  .object({ elements: z.number().int().nonnegative(), of: z.number().int().positive() })
  .refine(({ elements, of }) => elements < of, 'Told only where fewer elements were read than the change reaches')
export type CadValuesRead = z.infer<typeof cadValuesReadSchema>

export const valuesReadOf = (picture: unknown): CadValuesRead | undefined =>
  cadValuesReadSchema.safeParse(typeof picture === 'object' && picture !== null ? (picture as { valuesRead?: unknown }).valuesRead : undefined).data

const furtherPlansSchema = z
  .array(z.unknown())
  .max(MAX_FURTHER_PLANS)
  .transform((plans) => plans.flatMap((plan) => cadPlanSchema.safeParse(plan).data ?? []))

export interface CadPicture {
  plan: CadPlan | null
  furtherPlans?: CadPlan[]
  /** The wall, slab and roof builds the rows name, by that name. */
  composites: Record<string, CadComposite>
  unlike?: string[]
  /** What the CAD program itself calls the properties the change writes, and what it measures them in. */
  fields?: CadFields
  carried?: CadCarried
  identities?: CadIdentities
  valuesRead?: CadValuesRead
  leftBehind?: CadLeftBehind[]
}

const unlikeSchema = z.array(z.string().max(36)).max(MAX_UNLIKE)

export interface ValuesOfProperty {
  key: string
  values: { value: string; elements: number }[]
}

export function valuesByProperty(identities: unknown): ValuesOfProperty[] {
  const found = new Map<string, Map<string, number>>()
  for (const values of Object.values(cadIdentitiesSchema.safeParse(identities).data ?? {})) {
    for (const [key, value] of Object.entries(values)) {
      const counts = found.get(key) ?? new Map<string, number>()
      found.set(key, counts.set(value, (counts.get(value) ?? 0) + 1))
    }
  }
  return [...found].map(([key, counts]) => ({
    key,
    values: [...counts].map(([value, elements]) => ({ value, elements })).sort((a, b) => b.elements - a.elements),
  }))
}

export const saysMoreThanItsPlan = ({ composites, unlike, carried, identities, valuesRead }: CadPicture): boolean =>
  Object.keys(composites).length > 0 || Boolean(unlike?.length) || Boolean(carried?.length) || Object.keys(identities ?? {}).length > 0 || valuesRead !== undefined

/** A drawing that cannot be read costs the drawing, never the answer it came with. */
export function pictureOf({ plan, furtherPlans, composites, unlike, fields, carried, identities, valuesRead }: Partial<Record<keyof CadPicture, unknown>>): CadPicture | null {
  const picture = {
    plan: cadPlanSchema.safeParse(plan).data ?? null,
    furtherPlans: furtherPlansSchema.safeParse(furtherPlans).data,
    composites: cadCompositesSchema.safeParse(composites).data ?? {},
    unlike: unlikeSchema.safeParse(unlike).data,
    fields: cadFieldsSchema.safeParse(fields).data,
    carried: cadCarriedSchema.safeParse(carried).data,
    identities: cadIdentitiesSchema.safeParse(identities).data,
    valuesRead: cadValuesReadSchema.safeParse(valuesRead).data,
  }
  return picture.plan || picture.fields || saysMoreThanItsPlan(picture) ? picture : null
}

export const withLeftBehind = (picture: CadPicture | null, leftBehind?: CadLeftBehind[]): CadPicture | null =>
  leftBehind ? { ...(picture ?? { plan: null, composites: {} }), leftBehind } : picture
