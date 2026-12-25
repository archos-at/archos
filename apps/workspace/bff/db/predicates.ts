import { sql, type SQL, type SQLWrapper } from 'drizzle-orm'
import type { DayInZone } from '@/lib/day-bound'

export function isNotTrue(condition: SQLWrapper): SQL<boolean> {
  return sql<boolean>`(${condition}) IS NOT TRUE`
}

/** A `Date` holds milliseconds and `timestamptz` microseconds, so a value read back is equal only at this precision. */
export function inMilliseconds(column: SQLWrapper): SQL {
  return sql`date_trunc('milliseconds', ${column})`
}

export function atInstant(column: SQLWrapper, at: Date): SQL<boolean> {
  return sql<boolean>`${inMilliseconds(column)} = ${at}`
}

export function notAfterInstant(column: SQLWrapper, at: Date): SQL<boolean> {
  return sql<boolean>`${inMilliseconds(column)} <= ${at}`
}

export function fromDayOn(column: SQLWrapper, { day, timeZone }: DayInZone): SQL<boolean> {
  return sql<boolean>`${column} >= (${day}::date::timestamp AT TIME ZONE ${timeZone}::text)`
}

export function throughDayOn(column: SQLWrapper, { day, timeZone }: DayInZone): SQL<boolean> {
  return sql<boolean>`${column} < ((${day}::date + 1)::timestamp AT TIME ZONE ${timeZone}::text)`
}

/** The calendar day, YYYY-MM-DD, on which the instant falls on the clocks of that zone. */
export function calendarDayOf(column: SQLWrapper, timeZone: string): SQL<string> {
  return sql<string>`to_char(${column} AT TIME ZONE ${timeZone}::text, 'YYYY-MM-DD')`
}
