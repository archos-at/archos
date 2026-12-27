import 'server-only'
import { and, eq, gt, inArray, isNull, lte, ne, notInArray, or, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { inboxItems, type InboxItem } from '@/lib/db/schema/inbox'
import { canonicalRows } from './canonical-rows'
import { type InboxTypeScope, typeFilter } from './inbox-item-predicates'
import { ENDED_BY_READER } from './inbox-state'
import { storedInboxTypesOf } from './types'

const ASKED_LIMIT = 200

/** Still open, whatever the one who was asked did with it in their own inbox, unless that is what ends it. */
const stillOpen = () =>
  and(
    eq(inboxItems.actionable, true),
    isNull(inboxItems.resolvedAt),
    isNull(inboxItems.inertAt),
    or(isNull(inboxItems.archivedAt), notInArray(inboxItems.type, storedInboxTypesOf(ENDED_BY_READER))),
  )

const askedBy = (organizationId: string, askedByUserId: string) =>
  and(eq(inboxItems.organizationId, organizationId), eq(inboxItems.askedBy, askedByUserId), ne(inboxItems.recipientUserId, askedByUserId), stillOpen())

export async function listOpenAskedBy(organizationId: string, askedByUserId: string, types: InboxTypeScope): Promise<InboxItem[]> {
  return canonicalRows(
    getDb()
      .select()
      .from(inboxItems)
      .where(and(askedBy(organizationId, askedByUserId), typeFilter(types)))
      .orderBy(inboxItems.askedAt)
      .limit(ASKED_LIMIT),
  )
}

export async function findOpenAskedBy(organizationId: string, askedByUserId: string, itemId: string, types: InboxTypeScope): Promise<InboxItem | null> {
  const [row] = await canonicalRows(
    getDb()
      .select()
      .from(inboxItems)
      .where(and(askedBy(organizationId, askedByUserId), eq(inboxItems.id, itemId), typeFilter(types)))
      .limit(1),
  )
  return row ?? null
}

/** Who put one of these requests off, and until when. */
export async function postponedRequests(organizationId: string, groupKeys: readonly string[]): Promise<{ recipientUserId: string; groupKey: string; until: Date }[]> {
  if (groupKeys.length === 0) return []
  const rows = await getDb()
    .select({ recipientUserId: inboxItems.recipientUserId, groupKey: inboxItems.groupKey, until: inboxItems.snoozedUntil })
    .from(inboxItems)
    .where(and(eq(inboxItems.organizationId, organizationId), inArray(inboxItems.groupKey, [...groupKeys]), stillOpen(), gt(inboxItems.snoozedUntil, sql`now()`)))
  return rows.flatMap(({ until, ...row }) => (until ? [{ ...row, until }] : []))
}

/** Asks again: the request comes back as new to everyone who gave no day of their own, once a day. */
export async function remindOfAsked(organizationId: string, askedByUserId: string, groupKey: string, day: string): Promise<InboxItem[]> {
  return canonicalRows(
    getDb()
      .update(inboxItems)
      .set({
        actorUserId: askedByUserId,
        readAt: null,
        archivedAt: null,
        snoozedUntil: null,
        updatedAt: new Date(),
        payload: sql`${inboxItems.payload} || jsonb_build_object('remindedOn', ${day}::text)`,
      })
      .where(
        and(
          askedBy(organizationId, askedByUserId),
          eq(inboxItems.groupKey, groupKey),
          or(isNull(inboxItems.snoozedUntil), lte(inboxItems.snoozedUntil, sql`now()`)),
          sql`${inboxItems.payload}->>'remindedOn' is distinct from ${day}`,
        ),
      )
      .returning(),
  )
}
