import { SNOOZE_MAX_DAYS } from '@/lib/inbox/inbox-state'

export const LATER_CHOICES = ['hours', 'tomorrow', 'monday', 'month'] as const
export type LaterChoice = (typeof LATER_CHOICES)[number]

const MORNING_HOUR = 8
const HOURS_ON = 3

const morningIn = (now: Date, days: number): Date => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, MORNING_HOUR)

function inAMonth(now: Date): Date {
  const lastOfNext = new Date(now.getFullYear(), now.getMonth() + 2, 0).getDate()
  return new Date(now.getFullYear(), now.getMonth() + 1, Math.min(now.getDate(), lastOfNext), MORNING_HOUR)
}

/** Each choice with its moment, in the reader's own time; one that would say the same as another is left out. */
export function laterChoices(now: Date = new Date()): { choice: LaterChoice; at: Date }[] {
  const toMonday = (8 - now.getDay()) % 7 || 7
  const moments: Record<LaterChoice, Date> = {
    hours: new Date(now.getTime() + HOURS_ON * 3_600_000),
    tomorrow: morningIn(now, 1),
    monday: morningIn(now, toMonday),
    month: inAMonth(now),
  }
  return LATER_CHOICES.filter((choice) => choice !== 'monday' || toMonday > 1).map((choice) => ({ choice, at: moments[choice] }))
}

/** The morning of a calendar day (`YYYY-MM-DD`), or null when it is not ahead or further off than an item may wait. */
export function morningOf(day: string, now: Date = new Date()): Date | null {
  const at = new Date(`${day}T${String(MORNING_HOUR).padStart(2, '0')}:00:00`)
  if (Number.isNaN(at.getTime()) || at <= now) return null
  return at.getTime() - now.getTime() <= SNOOZE_MAX_DAYS * 86_400_000 ? at : null
}
