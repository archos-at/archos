import { z } from 'zod'
import { calendarDaySchema } from '@/lib/calendar-day'
import { REVIEW_RESPONSES } from '@/lib/drawing-reviews/roles'

const personId = z.string().trim().min(1).max(128)

export const MAX_MEETING_SHEETS = 50
export const MAX_MEETING_PEOPLE = 60

export const meetingPersonViewSchema = z.object({
  personId: z.string(),
  name: z.string(),
  label: z.string().nullable(),
  external: z.boolean(),
  present: z.boolean(),
})
export type MeetingPersonView = z.infer<typeof meetingPersonViewSchema>

export const walkItemSchema = z.object({
  annotationId: z.string(),
  number: z.number().int(),
  title: z.string(),
  officeOnly: z.boolean(),
})
export type WalkItem = z.infer<typeof walkItemSchema>

export const walkSheetSchema = z.object({
  documentId: z.string(),
  name: z.string(),
  items: z.array(walkItemSchema),
})
export type WalkSheet = z.infer<typeof walkSheetSchema>

export const meetingViewSchema = z.object({
  id: z.string(),
  documentId: z.string(),
  startedBy: z.string(),
  startedAt: z.string(),
  day: calendarDaySchema,
  endedAt: z.string().nullable(),
  people: z.array(meetingPersonViewSchema),
  sheets: z.array(walkSheetSchema),
})
export type MeetingView = z.infer<typeof meetingViewSchema>

export const meetingRecordViewSchema = z.object({
  meetingId: z.string(),
  annotationId: z.string(),
  documentId: z.string(),
  decision: z.string().nullable(),
  assigneeId: z.string().nullable(),
  assigneeName: z.string().nullable(),
  dueOn: z.string().nullable(),
  closed: z.boolean(),
  recordedBy: z.string(),
  recordedAt: z.string(),
  day: calendarDaySchema,
})
export type MeetingRecordView = z.infer<typeof meetingRecordViewSchema>

export const minutesSummarySchema = z.object({
  id: z.string(),
  reviewId: z.string().nullable(),
  meetingId: z.string().nullable(),
  asOf: z.string(),
  day: calendarDaySchema,
  sentAt: z.string().nullable(),
  sentDay: calendarDaySchema.nullable(),
})
export type MinutesSummary = z.infer<typeof minutesSummarySchema>

export const meetingProposalSchema = z.object({
  sheets: z.array(z.object({ documentId: z.string(), name: z.string() })),
  people: z.array(meetingPersonViewSchema.omit({ present: true })),
})
export type MeetingProposal = z.infer<typeof meetingProposalSchema>

export const documentMeetingResponseSchema = z.object({
  meeting: meetingViewSchema.nullable(),
  records: z.array(meetingRecordViewSchema),
  minutes: z.array(minutesSummarySchema),
  proposal: meetingProposalSchema.nullable(),
})
export type DocumentMeetingResponse = z.infer<typeof documentMeetingResponseSchema>

export const startMeetingRequestSchema = z
  .object({
    documentIds: z.array(z.guid()).min(1).max(MAX_MEETING_SHEETS).optional(),
    present: z.array(personId).max(MAX_MEETING_PEOPLE).default([]),
  })
  .strict()
export type StartMeetingRequest = z.input<typeof startMeetingRequestSchema>

export const changeMeetingRequestSchema = z
  .object({
    present: z.array(personId).max(MAX_MEETING_PEOPLE).optional(),
    end: z.literal(true).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'nothing to change')
export type ChangeMeetingRequest = z.input<typeof changeMeetingRequestSchema>

export const recordItemRequestSchema = z
  .object({
    annotationId: z.guid(),
    decision: z.string().trim().min(1).max(2000).nullable().optional(),
    assigneeUserId: personId.nullable().optional(),
    dueOn: calendarDaySchema.nullable().optional(),
    close: z.literal(true).optional(),
  })
  .strict()
export type RecordItemRequest = z.input<typeof recordItemRequestSchema>

export const meetingResponseSchema = z.object({ meeting: meetingViewSchema })
export const recordResponseSchema = z.object({ record: meetingRecordViewSchema })


export const MINUTES_COPIES = ['office', 'external'] as const
export type MinutesCopy = (typeof MINUTES_COPIES)[number]

export const MINUTES_ITEM_KINDS = ['correction', 'question', 'note', 'suggestion'] as const
export type MinutesItemKind = (typeof MINUTES_ITEM_KINDS)[number]

export const MINUTES_STATUSES = ['open', 'not_decided', 'closed', 'dismissed'] as const
export type MinutesStatus = (typeof MINUTES_STATUSES)[number]

export const MINUTES_DECISIONS = ['recorded', 'closed', 'discussed', 'raised', 'not_discussed', 'none'] as const
export type MinutesDecision = (typeof MINUTES_DECISIONS)[number]

const pinSchema = z.object({ page: z.number().int(), x: z.number(), y: z.number() })

export const minutesItemSchema = z.object({
  annotationId: z.string(),
  number: z.number().int(),
  kind: z.enum(MINUTES_ITEM_KINDS),
  title: z.string(),
  decision: z.enum(MINUTES_DECISIONS),
  decisionText: z.string().nullable(),
  actionBy: z.string().nullable(),
  dueOn: z.string().nullable(),
  status: z.enum(MINUTES_STATUSES),
  officeOnly: z.boolean(),
  byAgent: z.boolean(),
  pin: pinSchema.nullable(),
})
export type MinutesItem = z.infer<typeof minutesItemSchema>

export const minutesChangeSchema = z.object({
  annotationId: z.string(),
  number: z.number().int(),
  title: z.string(),
  answers: z.number().int().nullable(),
  notedBy: z.array(z.string()),
  officeOnly: z.boolean(),
  pin: pinSchema.nullable(),
})
export type MinutesChange = z.infer<typeof minutesChangeSchema>

export const minutesReadingSchema = z.object({ text: z.string(), officeOnly: z.boolean() })
export type MinutesReading = z.infer<typeof minutesReadingSchema>

export const minutesPersonSchema = z.object({
  personId: z.string(),
  name: z.string(),
  label: z.string().nullable(),
  external: z.boolean(),
})
export type MinutesPerson = z.infer<typeof minutesPersonSchema>

export const minutesResponseSchema = z.object({
  name: z.string(),
  label: z.string().nullable(),
  follows: z.boolean(),
  response: z.enum(REVIEW_RESPONSES).nullable(),
  respondedOn: z.string().nullable(),
  dueOn: z.string().nullable(),
})
export type MinutesResponse = z.infer<typeof minutesResponseSchema>

export const minutesContentsSchema = z.object({
  open: z.boolean().default(true),
  suggestions: z.boolean().default(true),
  closed: z.boolean().default(false),
  changes: z.boolean().default(true),
  sheet: z.boolean().default(true),
})
export type MinutesContents = z.infer<typeof minutesContentsSchema>
export const ALL_CONTENTS: MinutesContents = { open: true, suggestions: true, closed: false, changes: true, sheet: true }

export const minutesContentSchema = z.object({
  copy: z.enum(MINUTES_COPIES),
  office: z.string().nullable(),
  project: z.string().nullable(),
  sheet: z.string(),
  documentId: z.string(),
  revisionNumber: z.number().int().nullable(),
  asOf: z.string(),
  day: calendarDaySchema,
  meeting: z
    .object({ day: calendarDaySchema, present: z.array(minutesPersonSchema), absent: z.array(minutesPersonSchema) })
    .nullable(),
  items: z.array(minutesItemSchema),
  changes: z.object({ sinceRevision: z.number().int().nullable(), rows: z.array(minutesChangeSchema) }),
  readings: z.array(minutesReadingSchema),
  distribution: z.array(minutesPersonSchema),
  responses: z.array(minutesResponseSchema),
  contents: minutesContentsSchema,
  leftOut: z.object({ items: z.number().int(), readings: z.number().int() }).nullable(),
})
export type MinutesContent = z.infer<typeof minutesContentSchema>

export const minutesDraftResponseSchema = z.object({
  content: minutesContentSchema,
  candidates: z.array(minutesPersonSchema.extend({ ticked: z.boolean() })),
})
export type MinutesDraftResponse = z.infer<typeof minutesDraftResponseSchema>

export const minutesResponseBodySchema = z.object({ minutes: minutesSummarySchema, content: minutesContentSchema })
export type MinutesRead = z.infer<typeof minutesResponseBodySchema>

export const saveMinutesRequestSchema = z
  .object({
    contents: minutesContentsSchema.default(ALL_CONTENTS),
    distribution: z.array(personId).max(MAX_MEETING_PEOPLE).default([]),
    send: z.boolean().default(false),
  })
  .strict()
export type SaveMinutesRequest = z.input<typeof saveMinutesRequestSchema>

export const minutesCopyQuerySchema = z.object({ copy: z.enum(MINUTES_COPIES).default('office') })
