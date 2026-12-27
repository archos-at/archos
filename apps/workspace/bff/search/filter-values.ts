import { userIdOf } from '@/lib/auth/me'
import { dayOf, isDaysBack } from '@/lib/day-bound'
import { calendarDayIn, OFFICE_TIME_ZONE } from '@/lib/format'
import { DAY_RANGE_FILTERS, type DayRange, type DayRangeFilters, type DocumentFilters } from './search-wire'

const countsBack = (range: DayRange | undefined): boolean =>
  [range?.from, range?.to].some((bound) => bound !== undefined && isDaysBack(bound))

export const hasDaysBack = (filters: DocumentFilters | undefined): boolean =>
  DAY_RANGE_FILTERS.some((name) => countsBack(filters?.[name]))

function resolvedDays(filters: DocumentFilters | undefined, today: string): DayRangeFilters | null {
  const counted = DAY_RANGE_FILTERS.filter((name) => countsBack(filters?.[name]))
  if (counted.length === 0) return null
  return Object.fromEntries(
    counted.map((name) => {
      const { from, to } = filters?.[name] ?? {}
      return [name, { ...(from ? { from: dayOf(from, today) } : {}), ...(to ? { to: dayOf(to, today) } : {}) }]
    })
  )
}

export function withUploadersNamed(filters: DocumentFilters | undefined, caller: { readonly userId: string }): DocumentFilters | undefined {
  if (!filters?.uploadedBy) return filters
  return { ...filters, uploadedBy: [...new Set(filters.uploadedBy.map((named) => userIdOf(named, caller)))] }
}

export function filtersInReach(
  { userId, timeZone }: { readonly userId: string; readonly timeZone?: string },
  filters: DocumentFilters | undefined,
  now: Date = new Date()
): { filters: DocumentFilters | undefined; days: DayRangeFilters | null } {
  const days = resolvedDays(filters, calendarDayIn(timeZone ?? OFFICE_TIME_ZONE, now))
  const named = withUploadersNamed(filters, { userId })
  return { filters: days ? { ...named, ...days } : named, days }
}
