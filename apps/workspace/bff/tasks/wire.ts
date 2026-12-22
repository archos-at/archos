import { z } from 'zod'
import { DELEGATABLE_TASK_KINDS } from '@/lib/db/schema/task-model'
import { wallTimeToInstant } from '@/lib/wall-time'
import { canonicalTaskKind } from './task-vocabulary'

export const TASK_GOAL_MAX_CHARS = 500

export const delegateTaskRequestSchema = z
  .object({
    kind: z.preprocess(canonicalTaskKind, z.enum(DELEGATABLE_TASK_KINDS)),
    goal: z.string().trim().min(1).max(TASK_GOAL_MAX_CHARS),
    due: z.string().trim().min(4).max(40).optional(),
    cadence: z.string().trim().min(1).max(120).optional(),
    cadenceTimezone: z.string().trim().min(1).max(80).optional(),
  })
  .strict()

export type DelegateTaskRequest = z.infer<typeof delegateTaskRequestSchema>

export function parseTaskDue(due: string | undefined, timeZone: string): Date | null {
  if (!due) return null
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(due)
  const parsed = new Date(dateOnly ? `${due}T23:59:59.999Z` : due)
  if (Number.isNaN(parsed.getTime())) return null
  return dateOnly ? new Date(wallTimeToInstant(parsed.getTime(), timeZone)) : parsed
}
