import { BadRequestError } from '@/lib/api/errors'
import type { DefinitionTrigger, TaskDefinition } from '@/lib/db/schema/task-model'
import { minIntervalMinutesFromEnv, nextOccurrence, validateCron, validateDueAt } from './schedule'
import type { PatchJobInput } from './types'

const MINUTE_MS = 60_000

export interface TaskSchedule {
  trigger: DefinitionTrigger
  scheduleCron: string | null
  scheduleTimezone: string
  dueAt: Date | null
  enabled: boolean
  nextRunAt: Date | null
}

type ScheduleFields = Omit<TaskSchedule, 'trigger' | 'nextRunAt'>
type StoredSchedule = ScheduleFields & Pick<TaskDefinition, 'nextRunAt'>
type SchedulePatch = Pick<PatchJobInput, 'scheduleCron' | 'scheduleTimezone' | 'dueAt' | 'enabled'>

function triggerFor(scheduleCron: string | null, dueAt: Date | null): DefinitionTrigger {
  if (scheduleCron) return 'schedule'
  if (dueAt) return 'once'
  return 'manual'
}

function firstRunOf({ scheduleCron, scheduleTimezone, dueAt, enabled }: ScheduleFields): Date | null {
  if (scheduleCron) {
    validateCron(scheduleCron, scheduleTimezone, minIntervalMinutesFromEnv())
    const next = nextOccurrence(scheduleCron, scheduleTimezone, new Date())
    return enabled ? next : null
  }
  if (!dueAt) return null
  validateDueAt(dueAt)
  return enabled ? dueAt : null
}

export function newSchedule(fields: ScheduleFields): TaskSchedule {
  return { ...fields, trigger: triggerFor(fields.scheduleCron, fields.dueAt), nextRunAt: firstRunOf(fields) }
}

function sameMinute(a: Date | null, b: Date | null): boolean {
  if (!a || !b) return a === b
  return Math.floor(a.getTime() / MINUTE_MS) === Math.floor(b.getTime() / MINUTE_MS)
}

function patchedFields(existing: StoredSchedule, patch: SchedulePatch): ScheduleFields {
  const scheduleCron = patch.scheduleCron !== undefined ? patch.scheduleCron : existing.scheduleCron
  if (scheduleCron && patch.dueAt) {
    throw new BadRequestError('A task runs on a schedule or once at a due time, not both.')
  }
  const asked = patch.dueAt !== undefined ? patch.dueAt : existing.dueAt
  const dueAt = sameMinute(asked, existing.dueAt) ? existing.dueAt : asked
  return {
    scheduleCron,
    scheduleTimezone: patch.scheduleTimezone ?? existing.scheduleTimezone,
    dueAt: scheduleCron ? null : dueAt,
    enabled: patch.enabled ?? existing.enabled,
  }
}

function movesTheTime(existing: StoredSchedule, next: ScheduleFields): boolean {
  if (next.scheduleCron !== existing.scheduleCron) return true
  if (next.scheduleCron) return next.scheduleTimezone !== existing.scheduleTimezone
  return next.dueAt?.getTime() !== existing.dueAt?.getTime()
}

async function resumedRun(next: ScheduleFields, ranWhenDelegated: () => Promise<boolean>): Promise<Date | null> {
  if (next.scheduleCron) return firstRunOf(next)
  if (!next.dueAt || next.dueAt.getTime() <= Date.now()) return null
  return (await ranWhenDelegated()) ? null : next.dueAt
}

export async function patchedSchedule(
  existing: StoredSchedule,
  patch: SchedulePatch,
  ranWhenDelegated: () => Promise<boolean>,
): Promise<TaskSchedule> {
  const next = patchedFields(existing, patch)
  if (movesTheTime(existing, next)) return newSchedule(next)
  const trigger = triggerFor(next.scheduleCron, next.dueAt)
  if (!next.enabled) return { ...next, trigger, nextRunAt: null }
  const resumes = !existing.enabled
  return { ...next, trigger, nextRunAt: resumes ? await resumedRun(next, ranWhenDelegated) : existing.nextRunAt }
}
