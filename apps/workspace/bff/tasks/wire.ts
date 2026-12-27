import { z } from 'zod'
import { calendarDaySchema } from '@/lib/calendar-day'
import { DELEGATABLE_TASK_KINDS } from '@/lib/db/schema/task-model'
import { wallTimeToInstant } from '@/lib/wall-time'
import { canonicalTaskKind } from './task-vocabulary'

export const TASK_GOAL_MAX_CHARS = 500

export const delegateTaskRequestSchema = z
  .object({
    kind: z.preprocess(canonicalTaskKind, z.enum(DELEGATABLE_TASK_KINDS).exclude(['revision'])),
    goal: z.string().trim().min(1).max(TASK_GOAL_MAX_CHARS),
    due: z
      .string()
      .trim()
      .max(40)
      .refine((value) => parseTaskDue(value, 'UTC') !== null, 'Not a date that exists. Send YYYY-MM-DD, or a full ISO time.')
      .optional(),
    cadence: z.string().trim().min(1).max(120).optional(),
    cadenceTimezone: z.string().trim().min(1).max(80).optional(),
  })
  .strict()

export function parseTaskDue(due: string | undefined, timeZone: string): Date | null {
  if (!due) return null
  const [day = '', time] = due.split(/[T ]/)
  if (!calendarDaySchema.safeParse(day).success) return null
  if (time === undefined) return new Date(wallTimeToInstant(Date.parse(`${day}T23:59:59.999Z`), timeZone))
  const zoned = /(z|[+-]\d{2}(:?\d{2})?)$/i.test(time)
  const instant = new Date(zoned ? due : `${day}T${time}Z`)
  if (Number.isNaN(instant.getTime())) return null
  return zoned ? instant : new Date(wallTimeToInstant(instant.getTime(), timeZone))
}
