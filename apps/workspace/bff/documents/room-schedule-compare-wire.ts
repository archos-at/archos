import { z } from 'zod'

export const MAX_COMPARED_PLANS = 8
export const SCHEDULE_EXTENSIONS = ['.xlsx', '.xlsm', '.csv', '.tsv', '.txt', '.pdf'] as const

export const roomScheduleCompareBodySchema = z
  .object({
    plans: z
      .array(
        z
          .object({
            documentId: z.guid().describe('A PDF floor plan of this project, from a project document listing.'),
            pages: z
              .array(z.number().int().min(1).max(2000))
              .min(1)
              .max(200)
              .optional()
              .describe('1-based pages to read; every page when left out.'),
          })
          .strict()
      )
      .min(1)
      .max(MAX_COMPARED_PLANS)
      .describe('The plans whose room stamps are compared.'),
    scheduleId: z
      .guid()
      .describe('The room schedule or area list of this project: an xlsx, csv or a PDF that prints a table.'),
  })
  .strict()
export type RoomScheduleCompareBody = z.infer<typeof roomScheduleCompareBodySchema>

const CHECKS = ['matches', 'differs', 'undecided', 'not_compared'] as const
export type RoomCheck = (typeof CHECKS)[number]
const STATUSES = ['matches', 'differs', 'undecided'] as const
export type RoomStatus = (typeof STATUSES)[number]
export const UNREAD_REASONS = [
  'scan',
  'no_stamps',
  'no_printed_areas',
  'unreadable',
  'no_header',
  'unsupported',
  'page_missing',
  'pages_capped',
] as const
export type UnreadReason = (typeof UNREAD_REASONS)[number]

const unit = z.number().min(0).max(1)
const text = z.string().nullable()

const planRoomSchema = z.object({
  source: z.string(),
  page: z.number().int().min(1),
  box: z.tuple([unit, unit, unit, unit]),
  number: text,
  name: text,
  area: z.number().nullable(),
  area_text: text,
  finish: text,
  lines: z.array(z.string()).max(8),
  measured: z
    .object({
      value: z.number(),
      low: z.number(),
      high: z.number(),
      provenance: z.enum(['vector_verified', 'vector_estimated']),
      scale_ratio: z.number().nullable(),
    })
    .nullable()
    .optional(),
})
export type PlanRoom = z.infer<typeof planRoomSchema>

const scheduleRowSchema = z.object({
  row: z.number().int(),
  sheet: text,
  page: z.number().int().nullable(),
  number: text,
  name: text,
  area: z.number().nullable(),
  area_text: text,
  finish: text,
})
export type ScheduleRow = z.infer<typeof scheduleRowSchema>

const check = z.enum(CHECKS)
const comparedRoomSchema = z.object({
  status: z.enum(STATUSES),
  matched_by: z.enum(['number', 'name']),
  checks: z.object({ number: check, name: check, area: check, finish: check }),
  area_difference: z.number().nullable(),
  plan: planRoomSchema,
  row: scheduleRowSchema,
})
export type ComparedRoom = z.infer<typeof comparedRoomSchema>

const countsSchema = z.object({
  matches: z.number().int(),
  differs: z.number().int(),
  undecided: z.number().int(),
  only_in_plan: z.number().int(),
  only_in_schedule: z.number().int(),
})

export const roomScheduleComparisonSchema = z.object({
  tolerance: z.object({ share: z.number(), floor_m2: z.number() }),
  columns: z.object({ number: z.string(), name: z.string(), area: z.string(), finish: z.string() }).partial(),
  ignored_columns: z.array(z.string()),
  schedule_rows: z.number().int(),
  counts: countsSchema,
  rooms: z.array(comparedRoomSchema),
  only_in_plan: z.array(planRoomSchema),
  only_in_schedule: z.array(scheduleRowSchema),
  ambiguous: z.array(z.object({ number: z.string(), plan: z.array(planRoomSchema), rows: z.array(scheduleRowSchema) })),
  unread: z.array(
    z.object({ source: z.string(), page: z.number().int().nullable(), reason: z.enum(UNREAD_REASONS) })
  ),
})

export type RoomScheduleComparison = z.infer<typeof roomScheduleComparisonSchema> & {
  /** File name per document id, for every source the answer names. */
  documents: Record<string, string>
}

export const roomScheduleComparePath = (projectId: string): string =>
  `/api/projects/${encodeURIComponent(projectId)}/room-schedule-compare`

export const isScheduleFile = (filename: string): boolean =>
  SCHEDULE_EXTENSIONS.some((extension) => filename.toLowerCase().endsWith(extension))

export const isPlanFile = (filename: string): boolean => filename.toLowerCase().endsWith('.pdf')
