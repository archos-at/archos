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
  count: 0,
  snap: 1,
}
const MOST_COUNT_POINTS = 3
const EXACT: ReadonlySet<TapeOperation> = new Set(['distance', 'room', 'rooms_detected'])

export const measureRequestSchema = z
  .object({
    page: z.number().int().min(1).max(100_000).describe('The page, starting at 1.'),
    operation: z
      .enum(TAPE_OPERATIONS)
      .describe(
        '`distance` (two points), `path` (two or more), `area` (three or more corners in order), `room` (one point ' +
          'inside a room), `rooms_detected` (no points: every room of the page), `count` (two opposite corners of the ' +
          'area to count in, none for the whole page, then optionally one point on the symbol to count; or a box around ' +
          'one symbol alone, counted on the whole page), or `snap`.'
      ),
    points: z
      .array(pagePointSchema)
      .max(MAX_MEASURE_POINTS)
      .default([])
      .describe('[[x, y], ...]: shares of the page as shown, 0 to 1, origin top left; none for `rooms_detected`.'),
    what: z.string().trim().min(1).max(60).optional().describe('For `count`: what to count, in words, e.g. "doors".'),
  })
  .strict()
  .superRefine((value, context) => {
    const fewest = FEWEST_POINTS[value.operation]
    const exact = EXACT.has(value.operation)
    if (value.operation === 'count' && value.points.length > MOST_COUNT_POINTS) {
      context.addIssue({ code: 'custom', path: ['points'], message: `count takes at most ${MOST_COUNT_POINTS} points` })
    }
    if (value.points.length < fewest || (exact && value.points.length !== fewest)) {
      context.addIssue({
        code: 'custom',
        path: ['points'],
        message: `${value.operation} takes ${exact ? 'exactly' : 'at least'} ${fewest} point${fewest === 1 ? '' : 's'}`,
      })
    }
  })
export type MeasureRequest = z.input<typeof measureRequestSchema>

export const JUDGEMENT_KINDS = ['annexes', 'piers', 'wide_openings'] as const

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
  judgements: z
    .array(
      z.object({
        kind: z.enum(JUDGEMENT_KINDS),
        count: z.number().int(),
        otherwise: z.number().nullable(),
        widestM: z.number().nullable(),
      }),
    )
    .max(JUDGEMENT_KINDS.length)
    .optional()
    .describe(
      'Calls the reading made that the drawing does not settle, each a guess to show as one: `annexes` (small ' +
        'rooms opening only into this one, counted in), `piers` (left out), `wide_openings` (doorless openings ' +
        'wider than a door read as the room’s edge). `otherwise` is the area had the call gone the other way.',
    ),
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
type ShareBox = z.infer<typeof shareBox>

const SAME_PLACE = 0.5

function sharedArea(first: ShareBox, second: ShareBox): number {
  const width = Math.min(first[0] + first[2], second[0] + second[2]) - Math.max(first[0], second[0])
  const height = Math.min(first[1] + first[3], second[1] + second[3]) - Math.max(first[1], second[1])
  if (width <= 0 || height <= 0) return 0
  return (width * height) / Math.max(Math.min(first[2] * first[3], second[2] * second[3]), 1e-12)
}

function setApartFromTheExample({ total, example, boxes }: { total: number; example: ShareBox; boxes: ShareBox[] }) {
  const shares = boxes.map((box) => sharedArea(box, example))
  const own = shares.indexOf(Math.max(-1, ...shares))
  if (own < 0 || shares[own] < SAME_PLACE) return { total, withExample: total + 1, example, boxes }
  return { total: total - 1, withExample: total, example, boxes: boxes.filter((_, index) => index !== own) }
}

const KIND_WORDS = z.string().trim().min(1).max(60)

const symbolSchema = z
  .object({
    kind: KIND_WORDS.describe('What the symbol is, in the words the sheet uses for it.'),
    sure: z.number().min(0).max(1),
    meaning: z.string().max(200).nullable().describe('The line of the sheet (a legend) that says what the symbol means.'),
  })
  .nullish()
  .catch(null)
  .describe('What the symbol is, read from the whole sheet by the decision model; never the number.')

export const tapeCountSchema = z
  .object({
    total: z.number().int().min(0).describe('How many sure places, besides the example.'),
    withExample: z
      .number()
      .int()
      .min(0)
      .optional()
      .describe('`total` and the example: the count when the example itself sits on the drawing, not in a legend.'),
    example: shareBox.nullable().describe('The symbol pointed at; null when the kind was named in words or nothing was.'),
    boxes: z.array(shareBox).max(200).describe('Each sure place besides the example, in reading order.'),
    unsure: z.array(shareBox).max(200).default([]).describe('Places that may be the kind: for the person to accept or reject.'),
    symbol: symbolSchema,
    lookedFor: z.string().max(200).nullish().describe('What was counted, as the person named it.'),
    within: shareBox.nullish().describe('The area counted in.'),
    suggestions: z
      .array(z.object({ kind: KIND_WORDS.describe('A kind the sheet names, in its words.'), found: z.number().int().min(0) }))
      .max(12)
      .default([])
      .describe('What the decision model saw in the area, to count next; never the result.'),
    kinds: z
      .array(z.object({ kind: KIND_WORDS.describe('A kind the sheet names, in its words.'), found: z.number().int().min(0) }))
      .max(40)
      .default([])
      .describe(
        'Every kind the page names that a person would count, with how many places on the whole page were sorted into it ' +
          '(sure or to check), most first; the kind just counted among them. Empty when the page could not be read.'
      ),
    read: z.boolean().optional().describe('Whether the decision model looked at the places; false: linework only.'),
    exampleInLegend: z.boolean().optional().describe('The symbol pointed at is a legend’s sample, so it is not counted.'),
    notLookedAt: z.number().int().min(0).optional().describe('Places the model could not look at in time; they are among those to check.'),
    leftOut: z.number().int().min(0).optional().describe('Symbols in the area past what one count looks at; a smaller frame counts them.'),
  })
  .transform(({ withExample, example, ...count }) => {
    const shown = example ?? count.within ?? ([0, 0, 1, 1] as ShareBox)
    if (withExample !== undefined) return { ...count, example: shown, pointed: example !== null, withExample }
    return { ...count, ...setApartFromTheExample({ ...count, example: shown }), pointed: example !== null } // drop after release 2026-W51
  })
export type TapeCount = z.infer<typeof tapeCountSchema>

export const ROOM_USES = ['living', 'bedroom', 'kitchen', 'dining', 'bathroom', 'wc', 'hall', 'corridor', 'stair', 'lift', 'storage', 'wardrobe', 'utility', 'technical', 'shaft', 'office', 'meeting', 'classroom', 'shop', 'garage', 'balcony', 'terrace', 'outside', 'other'] as const

export const detectedRoomSchema = z.object({
  points: z
    .array(place)
    .max(MAX_MEASURE_POINTS)
    .refine((points) => points.length === 0 || points.length >= 3)
    .describe('The outline from the linework; empty for a room seen on the sheet whose walls do not close.'),
  labelAt: place,
  label: z.string().max(200).nullish().describe('The text that labels the room on the sheet, as printed.'),
  name: z.string().max(200).nullish().describe('The room’s name: what a legend on the sheet says its label means, or the label itself.'),
  use: z.enum(ROOM_USES).nullish().catch(null).describe('For an unlabelled room: what it looks used as.'),
  stamp: z.array(z.string().max(200)).max(12),
  printedArea: z.string().max(200).nullable(),
  stampsInside: z.number().int().min(0),
  reading: z
    .object({ use: z.enum(ROOM_USES), sure: z.number().min(0).max(1), room: z.number().min(0).max(1), several: z.number().min(0).max(1) })
    .nullish()
    .catch(null),
  method: z
    .enum(['walls', 'weights'])
    .optional()
    .describe('Which reading the measured outline is: the walls as objects, or the line weights where no walls close.'),
  alternative: z
    .array(place)
    .max(MAX_MEASURE_POINTS)
    .optional()
    .describe('The outline the other reading gives, while nobody settled which is right; none when settled.'),
  measurement: tapeMeasurementSchema.optional(),
  noNumber: tapeNoNumberSchema.optional(),
})
export type DetectedRoom = z.infer<typeof detectedRoomSchema>

export const MAX_DETECTED_ROOMS = 400

export const tapeRoomsSchema = z.object({
  rooms: z.array(detectedRoomSchema).max(MAX_DETECTED_ROOMS),
  scales: z.array(z.object({ ratio: z.number().positive(), basis: z.string().max(400) })).max(20),
  capped: z.boolean(),
  read: z.boolean().optional().describe('Whether the decision model read the whole sheet; false: closed outlines only.'),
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
