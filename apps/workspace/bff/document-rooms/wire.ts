import { z } from 'zod'
import { MAX_MEASURE_POINTS, pagePointSchema } from '@/lib/annotations/measure-shapes'
import { pageQueryShape } from '@/lib/api/offset-page'
import {
  MAX_DETECTED_ROOMS,
  ROOM_USES,
  tapeMeasurementSchema,
  tapeNoNumberSchema,
  type TapeMeasurement,
  type TapeNoNumber,
} from '@/lib/drawing-tape/wire'

export const ROOM_LIST_MEDIA_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

export const ROOM_PAGE_STATES = ['reading', 'read', 'failed', 'scan', 'too_dense'] as const
export type RoomPageState = (typeof ROOM_PAGE_STATES)[number]
export const ROOM_READ_TRIGGERS = ['opened', 'agent', 'scale', 'retry'] as const
export type RoomReadTrigger = (typeof ROOM_READ_TRIGGERS)[number]
export const ROOM_METHODS = ['walls', 'weights'] as const
export type RoomMethod = (typeof ROOM_METHODS)[number]
export type RoomUse = (typeof ROOM_USES)[number]
export type RoomCarryOutcome = 'applied'
export type StoredMeasurement = TapeMeasurement
export type StoredNoNumber = TapeNoNumber

export interface RoomScale {
  ratio: number
  basis: string
}

export interface RoomPremise {
  label: string | null
  labelAt: [number, number]
}

const pageNumber = z.number().int().min(1).max(100_000)

export const ROOM_PAGES_PER_ANSWER = 5

export const listRoomsQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(20).optional().describe(`Pages per answer, default ${ROOM_PAGES_PER_ANSWER}.`),
    cursor: pageQueryShape.cursor,
    page: z.coerce.number().int().min(1).max(100_000).optional().describe('Only this page.'),
  })
  .strict()
export type ListRoomsQuery = z.infer<typeof listRoomsQuerySchema>

export const exportRoomsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(100_000).optional().describe('Only this page.'),
  })
  .strict()
export type ExportRoomsQuery = z.infer<typeof exportRoomsQuerySchema>

export const readRoomsRequestSchema = z
  .object({
    page: pageNumber.describe('The page, from 1.'),
    trigger: z
      .enum(['opened', 'agent', 'retry'])
      .default('opened')
      .describe('`agent` when an agent asks; `retry` when a person asks to read a failed page again now, before its `retryAt`.'),
  })
  .strict()
export type ReadRoomsRequest = z.input<typeof readRoomsRequestSchema>

export const updateRoomRequestSchema = z
  .object({
    points: z
      .array(pagePointSchema)
      .min(3)
      .max(MAX_MEASURE_POINTS)
      .describe('Corners in order as page shares, origin top left.'),
    expectedRevision: z
      .number()
      .int()
      .min(1)
      .describe('The `revision` read.'),
  })
  .strict()
export type UpdateRoomRequest = z.infer<typeof updateRoomRequestSchema>

export const revertCorrectionRequestSchema = z
  .object({
    expectedRevision: z
      .number()
      .int()
      .min(1)
      .optional()
      .describe('The `revision` read.'),
  })
  .strict()
export type RevertCorrectionRequest = z.infer<typeof revertCorrectionRequestSchema>

const place = z.tuple([z.number(), z.number()])

export const roomCorrectionViewSchema = z.object({
  id: z.string(),
  by: z.string(),
  byName: z
    .string()
    .nullable()
    .describe(
      'Who corrected the room, by name; null where the office directory does not know them.'
    ),
  at: z.string(),
  carried: z.boolean().describe('Carried from an earlier read of the page, not drawn on this one.'),
})
export type RoomCorrectionView = z.infer<typeof roomCorrectionViewSchema>

export const roomViewSchema = z.object({
  id: z.string(),
  page: z.number().int(),
  label: z.string().nullable(),
  name: z.string().nullable(),
  use: z.enum(ROOM_USES).nullable(),
  points: z.array(place).describe('The outline: a person’s correction where there is one, else the read; empty where the walls do not close.'),
  labelAt: place,
  method: z.enum(ROOM_METHODS).nullable(),
  alternative: z.array(place).describe('The other reading’s outline while nobody settled which is right; empty when settled.'),
  stamp: z.array(z.string()),
  printedArea: z.string().nullable(),
  stampsInside: z.number().int(),
  measurement: tapeMeasurementSchema.nullable(),
  noNumber: tapeNoNumberSchema.nullable(),
  revision: z.number().int(),
  correction: roomCorrectionViewSchema.nullable(),
})
export type RoomView = z.infer<typeof roomViewSchema>

export const roomPageViewSchema = z.object({
  page: z.number().int(),
  state: z.enum(ROOM_PAGE_STATES),
  stale: z.boolean().describe('The scale changed since the read: read the page again for areas at the new scale.'),
  scales: z.array(z.object({ ratio: z.number(), basis: z.string() })),
  read: z.boolean().describe('Whether the decision model read the page: names come from it.'),
  capped: z.boolean(),
  reason: z.string().nullable(),
  readAt: z.string().nullable(),
  retryAt: z
    .string()
    .nullable()
    .describe('When a failed page is read again on its own, already past once its scale changed since; null when it is not.'),
  rooms: z.array(roomViewSchema).max(MAX_DETECTED_ROOMS),
})
export type RoomPageView = z.infer<typeof roomPageViewSchema>

/** The rooms of every page read, whichever pages one answer lists. */
export interface RoomTotals {
  pages: number
  rooms: number
  sum: number
  /** The rooms inside whose area the sum adds. */
  measured: number
  outdoorSum: number
  outdoorRooms: number
  withoutArea: number
  stamps: number
  stampsFit: number
}

export interface RoomsListResponse {
  versionId: string | null
  nextCursor: string | null
  canCorrect: boolean
  pages: RoomPageView[]
  totals: RoomTotals
}

export interface RoomResponse {
  room: RoomView
}
