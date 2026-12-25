import { sql } from 'drizzle-orm'
import type { AnyPgColumn } from 'drizzle-orm/pg-core'
import { MAX_MENTIONS_PER_MESSAGE } from '@/lib/limits/catalog'

export const mentionsBounded = (column: AnyPgColumn) =>
  sql`CASE WHEN jsonb_typeof(${column}) = 'array' THEN jsonb_array_length(${column}) <= ${sql.raw(String(MAX_MENTIONS_PER_MESSAGE))} ELSE false END`
