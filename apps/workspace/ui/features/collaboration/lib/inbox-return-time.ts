import { addCalendarDays, formatShortDay, formatTimeOfDay, localCalendarDay } from '@/lib/format'

export function formatReturn(moment: string, locale?: string, now: Date = new Date()): string {
  const day = localCalendarDay(new Date(moment))
  const today = localCalendarDay(now)
  const near = day === today ? 0 : day === addCalendarDays(today, 1) ? 1 : null
  const said = near === null ? formatShortDay(day, locale, today) : new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(near, 'day')
  return `${said}, ${formatTimeOfDay(moment, locale)}`
}
