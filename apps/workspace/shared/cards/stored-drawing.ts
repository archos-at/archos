import { z } from 'zod'

/** The drawing cards an answer could carry until January 2027. A chat still holds them, and shows what they say as a table. */
export const STORED_DRAWING_TYPES = [
  'building_section',
  'stair_diagram',
  'dimension_diagram',
  'setback_plan',
  'egress_diagram',
  'daylight_incidence',
  'guardrail_check',
  'fire_access_plan',
] as const

const types: ReadonlySet<unknown> = new Set(STORED_DRAWING_TYPES)

export const isStoredDrawingType = (type: unknown): boolean => types.has(type)

const drawingSchema = z.looseObject({ type: z.enum(STORED_DRAWING_TYPES) })
export type StoredDrawing = z.infer<typeof drawingSchema>

export const storedDrawingCardSchema = z.object({ type: z.literal('stored_drawing'), drawing: drawingSchema })
