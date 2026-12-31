import 'server-only'
import { inArray, sql, type SQL } from 'drizzle-orm'
import { inboxItems, type InboxItemType } from '@/lib/db/schema/inbox'
import { GOES_STALE, STALE_AFTER_DAYS } from './inbox-stale'
import { MARKS_SET_GROUP_ANCHOR } from './registry'
import type { InboxPlace } from './inbox-state'
import { storedInboxTypesOf } from './types'

export const EVERY_INBOX_TYPE = 'every-type' as const

export type InboxTypeScope = readonly InboxItemType[] | typeof EVERY_INBOX_TYPE

export function typeFilter(types: InboxTypeScope | undefined) {
  if (!types || types === EVERY_INBOX_TYPE) return undefined
  if (types.length === 0) return sql`false`
  return inArray(inboxItems.type, storedInboxTypesOf(types))
}

/** `placeOf` of inbox-state.ts, for the database. */
const PLACE = sql`(case
  when ${inboxItems.archivedAt} is not null or ${inboxItems.resolvedAt} is not null or ${inboxItems.inertAt} is not null then 'done'
  when ${inboxItems.snoozedUntil} > now() then 'later'
  when ${inboxItems.actionable} then 'todo'
  else 'news' end)`

export const isIn = (place: InboxPlace): SQL => sql`(${PLACE} = ${sql.raw(`'${place}'`)})`

/** `isStale` of inbox-stale.ts, for the database. */
export const isStaleRow = (): SQL =>
  sql`(${inArray(inboxItems.type, storedInboxTypesOf(GOES_STALE))} and ${inboxItems.payload}->>'dueOn' is null and ${inboxItems.updatedAt} < now() - make_interval(days => ${STALE_AFTER_DAYS}))`

/** When the item was over: the last of what ended it. */
export const doneAt = sql`greatest(${inboxItems.archivedAt}, ${inboxItems.resolvedAt}, ${inboxItems.inertAt})`

export const foldedOnItsAnchor = () => sql`${inboxItems.groupKey} NOT LIKE ${groupAnchorPattern(MARKS_SET_GROUP_ANCHOR)}`

export const groupAnchorPattern = (prefix: string): string => `%:${prefix.replace(/[\\%_]/g, (char) => `\\${char}`)}%`
