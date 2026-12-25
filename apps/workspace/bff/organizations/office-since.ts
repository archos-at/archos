import 'server-only'
import { dayOf, type DayInZone } from '@/lib/day-bound'
import { calendarDayIn } from '@/lib/format'
import { officeTimeZone } from './time-zone'

export async function officeSince(organizationId: string, bound: string | undefined, now: Date = new Date()): Promise<DayInZone | null> {
  if (bound === undefined) return null
  const timeZone = await officeTimeZone(organizationId)
  return { day: dayOf(bound, calendarDayIn(timeZone, now)), timeZone }
}
