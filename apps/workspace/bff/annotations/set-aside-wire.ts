import { z } from 'zod'

export const SET_ASIDE_REASONS = ['intended', 'agreed_with_client', 'not_relevant'] as const
export type SetAsideReason = (typeof SET_ASIDE_REASONS)[number]

export const MAX_SET_ASIDE_NOTE = 200
export const MAX_FINDING_SUBJECT = 120

export const findingSubject = z
  .string()
  .trim()
  .min(1)
  .max(MAX_FINDING_SUBJECT)
  .describe('What the finding is about, e.g. a room number or schedule row; a later check with the same subject here is not raised again once set aside.')

export const setAsideRequestSchema = z
  .object({
    reason: z.enum(SET_ASIDE_REASONS),
    note: z.string().trim().min(1).max(MAX_SET_ASIDE_NOTE).optional(),
  })
  .strict()
export type SetAsideRequest = z.input<typeof setAsideRequestSchema>

export const setAsideViewSchema = z.object({
  reason: z.enum(SET_ASIDE_REASONS),
  note: z.string().nullable(),
})
export type SetAsideView = z.infer<typeof setAsideViewSchema>

/** A finding set aside earlier that a later check matched and did not raise again. */
export const notRaisedViewSchema = z.object({
  annotationId: z.string(),
  documentId: z.string(),
  number: z.number().int(),
  page: z.number().int(),
  body: z.string(),
  reason: z.enum(SET_ASIDE_REASONS),
  note: z.string().nullable(),
  setAsideBy: z.string().nullable(),
  setAsideByName: z.string().nullable(),
  setAsideAt: z.string().nullable(),
})
export type NotRaisedView = z.infer<typeof notRaisedViewSchema>

export const SET_ASIDE_REFUSALS = {
  notAFinding: 'not-a-finding',
  notLive: 'not-live',
  notSetAside: 'not-set-aside',
  setAsideEarlier: 'set-aside-earlier',
} as const
