import { z } from 'zod'
import { calendarDaySchema } from './calendar-day'
import { addCalendarDays } from './format'

const DAY_OR_DAYS_BACK = /^(\d{4}-\d{2}-\d{2}|-\d{1,4}d)$/
const DAY_BOUND_REFUSAL = 'Send a day that exists as YYYY-MM-DD, or days back from today such as -7d.'

export const isDaysBack = (bound: string): boolean => bound.startsWith('-')

export const dayBoundSchema = z
  .string()
  .regex(DAY_OR_DAYS_BACK, DAY_BOUND_REFUSAL)
  .refine((bound) => isDaysBack(bound) || calendarDaySchema.safeParse(bound).success, DAY_BOUND_REFUSAL)

export const dayOf = (bound: string, today: string): string =>
  isDaysBack(bound) ? addCalendarDays(today, Number.parseInt(bound, 10)) : bound

export interface DayInZone {
  readonly day: string
  readonly timeZone: string
}

export const sinceSchema = (what: string) =>
  dayBoundSchema.optional().describe(`Only ${what} on or after this day: YYYY-MM-DD, or days back from today such as -7d.`)
