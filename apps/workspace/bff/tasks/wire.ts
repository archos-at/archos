import { z } from 'zod'
import { calendarDaySchema } from '@/lib/calendar-day'
import { DELEGATABLE_TASK_KINDS } from '@/lib/db/schema/task-model'
import { canonicalTaskKind } from './task-vocabulary'

export const TASK_GOAL_MAX_CHARS = 500

export const delegateTaskRequestSchema = z
  .object({
    kind: z.preprocess(canonicalTaskKind, z.enum(DELEGATABLE_TASK_KINDS)),
    goal: z.string().trim().min(1).max(TASK_GOAL_MAX_CHARS),
    due: z
      .string()
      .trim()
      .max(40)
      .refine((value) => parseTaskDue(value) !== null, 'Not a date that exists. Send YYYY-MM-DD, or a full ISO time.')
      .optional(),
    cadence: z.string().trim().min(1).max(120).optional(),
    cadenceTimezone: z.string().trim().min(1).max(80).optional(),
  })
  .strict()

export type DelegateTaskRequest = z.infer<typeof delegateTaskRequestSchema>

export function parseTaskDue(due: string | undefined): Date | null {
  if (!due) return null
  const [day = '', time] = due.split(/[T ]/)
  if (!calendarDaySchema.safeParse(day).success) return null
  const parsed = new Date(time === undefined ? `${day}T23:59:59.999Z` : due)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}
