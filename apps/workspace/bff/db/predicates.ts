import { sql, type SQL, type SQLWrapper } from 'drizzle-orm'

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
