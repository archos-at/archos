import { formatAbsoluteTime } from '@/lib/format'
import { clamp } from './calendar-words'
import { readCronFields } from './cron-fields'
import { cronInWords } from './cron-words'

export { formatTimeOfDay, weekdayName } from './calendar-words'

export type ScheduleFrequency = 'hourly' | 'daily' | 'weekly' | 'monthly'

export const SCHEDULE_FREQUENCIES: readonly ScheduleFrequency[] = [
  'hourly',
  'daily',
  'weekly',
  'monthly',
]

export interface CronParts {
  frequency: ScheduleFrequency
  minute: number
  hour: number
  weekdays: number[]
  monthDay: number
}

export const DEFAULT_CRON_PARTS: CronParts = {
  frequency: 'weekly',
  minute: 0,
  hour: 6,
  weekdays: [1],
  monthDay: 1,
}

export function buildCron(parts: CronParts): string {
  const minute = clamp(parts.minute, 0, 59)
  const hour = clamp(parts.hour, 0, 23)
  switch (parts.frequency) {
    case 'hourly':
      return `${minute} * * * *`
    case 'daily':
      return `${minute} ${hour} * * *`
    case 'weekly':
      return `${minute} ${hour} * * ${normalizeWeekdays(parts.weekdays).join(',')}`
    case 'monthly':
      return `${minute} ${hour} ${clamp(parts.monthDay, 1, 28)} * *`
  }
}

export function parseCronParts(cron: string | null | undefined): CronParts | null {
  const fields = cron ? readCronFields(cron) : null
  if (!fields || fields.minutes.length !== 1 || fields.months.length !== 12) return null
  const { hours, weekdays, monthDays } = fields
  const everyDay = weekdays.length === 7 && monthDays.length === 31
  const parts = { ...DEFAULT_CRON_PARTS, minute: fields.minutes[0] }
  if (hours.length === 24) return everyDay ? { ...parts, frequency: 'hourly' } : null
  if (hours.length !== 1) return null
  const [hour] = hours
  if (everyDay) return { ...parts, frequency: 'daily', hour }
  if (monthDays.length === 31) return { ...parts, frequency: 'weekly', hour, weekdays }
  if (weekdays.length === 7 && monthDays.length === 1 && monthDays[0] <= 28) return { ...parts, frequency: 'monthly', hour, monthDay: monthDays[0] }
  return null
}

export function isPlausibleCron(cron: string): boolean {
  const fields = cron.trim().split(/\s+/)
  if (fields.length !== 5) return false
  return fields.every((field) => /^[0-9A-Z*/,#\-]+$/i.test(field))
}

export function partsToTimeValue(parts: CronParts): string {
  return `${pad(clamp(parts.hour, 0, 23))}:${pad(clamp(parts.minute, 0, 59))}`
}

export function timeValueToParts(value: string): { hour: number; minute: number } | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim())
  if (!match) return null
  const hour = Number(match[1])
  const minute = Number(match[2])
  if (!Number.isInteger(hour) || !Number.isInteger(minute)) return null
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null
  return { hour, minute }
}

export function browserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}

export function supportedTimezones(): string[] {
  const supported = (Intl as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf
  if (typeof supported === 'function') {
    try {
      return supported('timeZone')
    } catch {
      /* fall through */
    }
  }
  return ['UTC', 'Europe/Vienna', 'Europe/Berlin', 'Europe/London', 'America/New_York']
}

type Translate = (key: string, values?: Record<string, string | number>) => string

export function scheduleSummary(
  t: Translate,
  cron: string | null,
  timezone: string,
  locale: string,
  options: { withTimezone?: boolean } = {},
): string {
  if (!cron) return t('list.manualOnly')
  const summary = cronInWords(t, cron, locale) ?? t('schedule.summaryCustom', { cron })
  return options.withTimezone === false
    ? summary
    : t('schedule.inTimezone', { summary, timezone })
}

export function whenSummary(
  t: Translate,
  job: { scheduleCron: string | null; dueAt: string | null; scheduleTimezone: string },
  locale: string,
  options: { withTimezone?: boolean } = {},
): string {
  if (!job.scheduleCron && job.dueAt) {
    const at = formatAbsoluteTime(job.dueAt, locale, job.scheduleTimezone)
    const summary = t('list.onceOn', { time: at })
    return options.withTimezone === false
      ? summary
      : t('schedule.inTimezone', { summary, timezone: job.scheduleTimezone })
  }
  return scheduleSummary(t, job.scheduleCron, job.scheduleTimezone, locale, options)
}

export function normalizeWeekdays(weekdays: readonly number[]): number[] {
  const days = [...new Set(weekdays.map((day) => clamp(day, 0, 6)))].sort((a, b) => a - b)
  return days.length > 0 ? days : [1]
}

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

export const CADENCES = ['once', 'recurring', 'manual'] as const
export type Cadence = (typeof CADENCES)[number]

export function cadenceOf(job: { scheduleCron: string | null; dueAt: string | null }): Cadence {
  if (job.scheduleCron) return 'recurring'
  if (job.dueAt) return 'once'
  return 'manual'
}

export function toDateTimeLocal(instant: Date): string {
  if (Number.isNaN(instant.getTime())) return ''
  const date = `${instant.getFullYear()}-${pad(instant.getMonth() + 1)}-${pad(instant.getDate())}`
  return `${date}T${pad(instant.getHours())}:${pad(instant.getMinutes())}`
}

export function defaultDueAt(now: Date = new Date()): Date {
  const due = new Date(now)
  due.setDate(due.getDate() + 1)
  due.setHours(9, 0, 0, 0)
  return due
}
