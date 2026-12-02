import { z } from 'zod'
import {
  MAX_MEASURE_POINTS,
  MEASURE_PROVENANCES,
  MEASURE_UNITS,
  pagePointSchema,
  SCALE_STATES,
} from '@/lib/annotations/measure-shapes'

export const TAPE_OPERATIONS = ['distance', 'path', 'area', 'room', 'rooms_detected', 'count', 'snap'] as const
export type TapeOperation = (typeof TAPE_OPERATIONS)[number]

const FEWEST_POINTS: Record<TapeOperation, number> = {
  distance: 2,
  path: 2,
  area: 3,
  room: 1,
  rooms_detected: 0,
  count: 2,
  snap: 1,
}
const EXACT: ReadonlySet<TapeOperation> = new Set(['distance', 'room', 'rooms_detected', 'count'])

export const measureRequestSchema = z
  .object({
    page: z.number().int().min(1).max(100_000).describe('The page, starting at 1.'),
    operation: z
      .enum(TAPE_OPERATIONS)
      .describe(
        '`distance` (two points), `path` (two or more), `area` (three or more corners in order), `room` (one point ' +
          'inside a room), `rooms_detected` (no points: every room of the page), `count` (two opposite corners of a ' +
          'box around one symbol), or `snap`.'
      ),
    points: z
      .array(pagePointSchema)
      .max(MAX_MEASURE_POINTS)
      .default([])
      .describe('[[x, y], ...]: shares of the page as shown, 0 to 1, origin top left; none for `rooms_detected`.'),
  })
  .strict()
  .superRefine((value, context) => {
    const fewest = FEWEST_POINTS[value.operation]
    const exact = EXACT.has(value.operation)
    if (value.points.length < fewest || (exact && value.points.length !== fewest)) {
      context.addIssue({
        code: 'custom',
        path: ['points'],
        message: `${value.operation} takes ${exact ? 'exactly' : 'at least'} ${fewest} point${fewest === 1 ? '' : 's'}`,
      })
    }
  })
export type MeasureRequest = z.input<typeof measureRequestSchema>

const place = z.tuple([z.number(), z.number()])

export const tapeMeasurementSchema = z.object({
  quantity: z.string(),
  value: z.number(),
  unit: z.enum(MEASURE_UNITS),
  low: z.number(),
  high: z.number(),
  provenance: z.enum(MEASURE_PROVENANCES),
  scaleState: z.enum(SCALE_STATES),
  scaleRatio: z.number().nullable(),
  printed: z.string().max(200).nullable(),
  printedCheck: z.object({ text: z.string().max(200), agrees: z.boolean().nullable() }).nullable().optional(),
  perimeter: z.number().nullable().optional(),
  verdict: z.enum(['met', 'not_met', 'undecidable']).nullable(),
  reasons: z.array(z.string()),
  points: z.array(place),
  room: z.array(z.string().max(200)).max(12).optional(),
})
export type TapeMeasurement = z.infer<typeof tapeMeasurementSchema>

export const TAPE_CODES = [
  'uncalibrated',
  'several_in_reach',
  'none_in_reach',
  'too_dense',
  'too_flat',
  'two_regions',
  'scan',
  'not_an_area',
  'no_room',
  'no_symbol',
  'other',
] as const
export type TapeCode = (typeof TAPE_CODES)[number]
const tapeCode = z.enum(TAPE_CODES).catch('other')

export const tapeNoNumberSchema = z.object({
  code: tapeCode,
  reason: z.string(),
  remedy: z.string(),
  scaleState: z.enum(SCALE_STATES).nullable(),
  candidates: z.array(place),
})
export type TapeNoNumber = z.infer<typeof tapeNoNumberSchema>

export const tapeSnapSchema = z.object({
  snapped: place.nullable(),
  movedPt: z.number().nullable(),
  code: tapeCode.nullable(),
  detail: z.string().nullable(),
  candidates: z.array(place),
})
export type TapeSnap = z.infer<typeof tapeSnapSchema>

const shareBox = z.tuple([z.number(), z.number(), z.number(), z.number()])

export const tapeCountSchema = z.object({
  total: z.number().int().min(0),
  example: shareBox,
  boxes: z.array(shareBox).max(200),
})
export type TapeCount = z.infer<typeof tapeCountSchema>

export const ROOM_USES = ['living', 'bedroom', 'kitchen', 'dining', 'bathroom', 'wc', 'hall', 'corridor', 'stair', 'lift', 'storage', 'wardrobe', 'utility', 'technical', 'shaft', 'office', 'meeting', 'classroom', 'shop', 'garage', 'balcony', 'terrace', 'outside', 'other'] as const

export const detectedRoomSchema = z.object({
  points: z.array(place).min(3).max(MAX_MEASURE_POINTS),
  labelAt: place,
  stamp: z.array(z.string().max(200)).max(12),
  printedArea: z.string().max(200).nullable(),
  stampsInside: z.number().int().min(0),
  reading: z
    .object({ use: z.enum(ROOM_USES), sure: z.number().min(0).max(1), room: z.number().min(0).max(1), several: z.number().min(0).max(1) })
    .nullish()
    .catch(null),
  measurement: tapeMeasurementSchema.optional(),
  noNumber: tapeNoNumberSchema.optional(),
})
export type DetectedRoom = z.infer<typeof detectedRoomSchema>

export const MAX_DETECTED_ROOMS = 400

export const tapeRoomsSchema = z.object({
  rooms: z.array(detectedRoomSchema).max(MAX_DETECTED_ROOMS),
  scales: z.array(z.object({ ratio: z.number().positive(), basis: z.string().max(400) })).max(20),
  capped: z.boolean(),
  versionId: z.string().nullish(),
})
export type TapeRooms = z.infer<typeof tapeRoomsSchema>

export const measureResponseSchema = z.union([
  z.object({ measurement: tapeMeasurementSchema }).strict(),
  z.object({ count: tapeCountSchema }).strict(),
  z.object({ rooms: tapeRoomsSchema }).strict(),
  z.object({ noNumber: tapeNoNumberSchema }).strict(),
  z.object({ snap: z.array(tapeSnapSchema) }).strict(),
])
export type MeasureResponse = z.infer<typeof measureResponseSchema>

export const measurePath = (documentId: string) => `/api/documents/${encodeURIComponent(documentId)}/measure`

export const isTapeDocument = (document: { filename: string }) => document.filename.toLowerCase().endsWith('.pdf')

export const MAX_KEPT_ROOMS = MAX_DETECTED_ROOMS
export const KEEP_SKIP_REASONS = ['not-found', 'changed', 'no-number'] as const

const keptRoomSchema = z
  .object({
    index: z
      .number()
      .int()
      .min(0)
      .max(MAX_DETECTED_ROOMS - 1)
      .describe('The room’s place in the `rooms` list `rooms_detected` answered, from 0.'),
    at: pagePointSchema.describe('The room’s `labelAt`: a room that no longer sits there is skipped as `changed`.'),
    body: z.string().trim().min(1).max(2000).describe('The text the kept measurement carries, e.g. the room’s name.'),
  })
  .strict()

export const keepRoomsRequestSchema = z
  .object({
    page: z.number().int().min(1).max(100_000).describe('The page the rooms were detected on, starting at 1.'),
    versionId: z.string().nullable().describe('The `versionId` `rooms_detected` answered: a newer version refuses the keep.'),
    rooms: z
      .array(keptRoomSchema)
      .min(1)
      .max(MAX_KEPT_ROOMS)
      .describe('The rooms to keep; a room without a number is skipped and named in `skipped`.'),
  })
  .strict()
export type KeepRoomsRequest = z.input<typeof keepRoomsRequestSchema>

export const keepRoomsResponseSchema = z.object({
  kept: z.number().int().min(0),
  annotationIds: z.array(z.string()),
  skipped: z.array(z.object({ index: z.number().int(), reason: z.enum(KEEP_SKIP_REASONS) })),
})
export type KeepRoomsResponse = z.infer<typeof keepRoomsResponseSchema>

export const keepRoomsPath = (documentId: string) => `/api/documents/${encodeURIComponent(documentId)}/rooms`
