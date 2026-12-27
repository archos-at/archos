import 'server-only'
import { and, eq, ne, or, sql, type SQL } from 'drizzle-orm'
import { documents } from '@/lib/db/schema/documents'

export function isPageRow(): SQL {
  const type = sql`coalesce(${documents.contentType}, '')`
  return and(
    eq(documents.authoredBy, 'user'),
    ne(documents.scope, 'session'),
    or(
      sql`${type} ~* '^\\s*text/(x-)?markdown\\s*(;|$)'`,
      and(sql`${type} ~* '^\\s*(application/octet-stream\\s*)?(;|$)'`, sql`${documents.filename} ~* '\\.(md|markdown)$'`),
    ),
  ) as SQL
}
