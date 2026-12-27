import 'server-only'
import { and, eq, inArray, gt, isNotNull, isNull, ne, notInArray, or, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { inboxItems, type InboxItem, type InboxItemType } from '@/lib/db/schema/inbox'
import type { ShareableResourceType } from '@/lib/db/schema/resource-shares'
import { isNotTrue, atInstant, notAfterInstant } from '@/lib/db/predicates'
import { canonicalItem } from './canonical-rows'
import { foldedOnItsAnchor, groupAnchorPattern, type InboxTypeScope, isIn, typeFilter } from './inbox-item-predicates'
import { NEVER_PUT_AWAY } from './inbox-vocabulary'
import { storedInboxTypesOf } from './types'

const mayBePutAway = notInArray(inboxItems.type, [...NEVER_PUT_AWAY])

const markReadValues = () => ({ readAt: new Date(), count: 0 })

export async function markInboxItemsRead(
  organizationId: string,
  recipientUserId: string,
  itemIds: string[],
  types: InboxTypeScope,
): Promise<number> {
  if (itemIds.length === 0) return 0
  const db = getDb()
  const rows = await db
    .update(inboxItems)
    .set(markReadValues())
    .where(
      and(
        eq(inboxItems.organizationId, organizationId),
        eq(inboxItems.recipientUserId, recipientUserId),
        inArray(inboxItems.id, itemIds),
        isNull(inboxItems.readAt),
        typeFilter(types),
      ),
    )
    .returning({ id: inboxItems.id })
  return rows.length
}

export async function markAllInboxItemsRead(
  organizationId: string,
  recipientUserId: string,
  types: InboxTypeScope,
): Promise<number> {
  const db = getDb()
  const rows = await db
    .update(inboxItems)
    .set(markReadValues())
    .where(
      and(
        eq(inboxItems.organizationId, organizationId),
        eq(inboxItems.recipientUserId, recipientUserId),
        isNull(inboxItems.readAt),
        typeFilter(types),
      ),
    )
    .returning({ id: inboxItems.id })
  return rows.length
}

export async function markInboxNewsRead(
  organizationId: string,
  recipientUserId: string,
  upTo: Date,
  types: InboxTypeScope,
): Promise<number> {
  const rows = await getDb()
    .update(inboxItems)
    .set(markReadValues())
    .where(
      and(
        eq(inboxItems.organizationId, organizationId),
        eq(inboxItems.recipientUserId, recipientUserId),
        isNull(inboxItems.readAt),
        isIn('news'),
        notAfterInstant(inboxItems.updatedAt, upTo),
        typeFilter(types),
      ),
    )
    .returning({ id: inboxItems.id })
  return rows.length
}

export async function markInboxItemsUnread(
  organizationId: string,
  recipientUserId: string,
  itemIds: string[],
  types: InboxTypeScope,
): Promise<number> {
  if (itemIds.length === 0) return 0
  const db = getDb()
  const rows = await db
    .update(inboxItems)
    .set({ readAt: null })
    .where(
      and(
        eq(inboxItems.organizationId, organizationId),
        eq(inboxItems.recipientUserId, recipientUserId),
        inArray(inboxItems.id, itemIds),
        isNotNull(inboxItems.readAt),
        isNull(inboxItems.archivedAt),
        isNull(inboxItems.inertAt),
        typeFilter(types),
      ),
    )
    .returning({ id: inboxItems.id })
  return rows.length
}

export async function unarchiveInboxItem(
  organizationId: string,
  recipientUserId: string,
  itemId: string,
  types: InboxTypeScope,
): Promise<boolean> {
  const db = getDb()
  const rows = await db
    .update(inboxItems)
    .set({ archivedAt: null })
    .where(
      and(
        eq(inboxItems.organizationId, organizationId),
        eq(inboxItems.recipientUserId, recipientUserId),
        eq(inboxItems.id, itemId),
        isNotNull(inboxItems.archivedAt),
        typeFilter(types),
      ),
    )
    .returning({ id: inboxItems.id })
  return rows.length > 0
}

export async function archiveAllInboxItems(
  organizationId: string,
  recipientUserId: string,
  types: InboxTypeScope,
  at: Date,
  only: { newsUpTo?: Date; itemIds?: readonly string[] } = {},
): Promise<number> {
  const db = getDb()
  const rows = await db
    .update(inboxItems)
    .set({ archivedAt: at, readAt: sql`coalesce(${inboxItems.readAt}, ${at.toISOString()}::timestamptz)`, count: 0 })
    .where(
      and(
        eq(inboxItems.organizationId, organizationId),
        eq(inboxItems.recipientUserId, recipientUserId),
        isNull(inboxItems.archivedAt),
        only.newsUpTo ? and(isIn('news'), notAfterInstant(inboxItems.updatedAt, only.newsUpTo)) : undefined,
        only.itemIds ? inArray(inboxItems.id, [...only.itemIds]) : undefined,
        mayBePutAway,
        typeFilter(types),
      ),
    )
    .returning({ id: inboxItems.id })
  return rows.length
}

export async function snoozeInboxItem(
  organizationId: string,
  recipientUserId: string,
  itemId: string,
  until: Date,
  types: InboxTypeScope,
): Promise<boolean> {
  const rows = await getDb()
    .update(inboxItems)
    .set({ snoozedUntil: until, readAt: sql`coalesce(${inboxItems.readAt}, now())`, count: 0 })
    .where(
      and(
        eq(inboxItems.organizationId, organizationId),
        eq(inboxItems.recipientUserId, recipientUserId),
        eq(inboxItems.id, itemId),
        isNotTrue(isIn('done')),
        typeFilter(types),
      ),
    )
    .returning({ id: inboxItems.id })
  return rows.length > 0
}

export async function unsnoozeInboxItem(
  organizationId: string,
  recipientUserId: string,
  itemId: string,
  types: InboxTypeScope,
): Promise<boolean> {
  const rows = await getDb()
    .update(inboxItems)
    .set({ snoozedUntil: null })
    .where(
      and(
        eq(inboxItems.organizationId, organizationId),
        eq(inboxItems.recipientUserId, recipientUserId),
        eq(inboxItems.id, itemId),
        gt(inboxItems.snoozedUntil, sql`now()`),
        typeFilter(types),
      ),
    )
    .returning({ id: inboxItems.id })
  return rows.length > 0
}

/** The postponed item is due again: it comes back as new. Null when it was postponed anew, brought back or finished. */
export async function returnSnoozedItem(
  organizationId: string,
  recipientUserId: string,
  itemId: string,
  until: Date,
): Promise<InboxItem | null> {
  const [row] = await getDb()
    .update(inboxItems)
    .set({ snoozedUntil: null, readAt: null, updatedAt: new Date() })
    .where(
      and(
        eq(inboxItems.organizationId, organizationId),
        eq(inboxItems.recipientUserId, recipientUserId),
        eq(inboxItems.id, itemId),
        atInstant(inboxItems.snoozedUntil, until),
        isNull(inboxItems.archivedAt),
        isNull(inboxItems.resolvedAt),
        isNull(inboxItems.inertAt),
      ),
    )
    .returning()
  return row ? canonicalItem(row) : null
}

export async function unarchiveInboxItemsArchivedAt(
  organizationId: string,
  recipientUserId: string,
  types: InboxTypeScope,
  at: Date,
): Promise<number> {
  const db = getDb()
  const rows = await db
    .update(inboxItems)
    .set({ archivedAt: null })
    .where(
      and(
        eq(inboxItems.organizationId, organizationId),
        eq(inboxItems.recipientUserId, recipientUserId),
        atInstant(inboxItems.archivedAt, at),
        typeFilter(types),
      ),
    )
    .returning({ id: inboxItems.id })
  return rows.length
}

export async function archiveInboxItem(
  organizationId: string,
  recipientUserId: string,
  itemId: string,
  types: InboxTypeScope,
  { outOfReach = false }: { outOfReach?: boolean } = {},
): Promise<boolean> {
  const db = getDb()
  const rows = await db
    .update(inboxItems)
    .set({ archivedAt: new Date() })
    .where(
      and(
        eq(inboxItems.organizationId, organizationId),
        eq(inboxItems.recipientUserId, recipientUserId),
        eq(inboxItems.id, itemId),
        outOfReach ? undefined : mayBePutAway,
        typeFilter(types),
      ),
    )
    .returning({ id: inboxItems.id })
  return rows.length > 0
}

export async function markResourceItemsRead(
  organizationId: string,
  recipientUserId: string,
  resourceType: ShareableResourceType,
  resourceId: string,
  only?: { groupAnchor?: string; types: InboxTypeScope },
): Promise<number> {
  const db = getDb()
  const rows = await db
    .update(inboxItems)
    .set(markReadValues())
    .where(
      and(
        eq(inboxItems.organizationId, organizationId),
        eq(inboxItems.recipientUserId, recipientUserId),
        eq(inboxItems.resourceType, resourceType),
        eq(inboxItems.resourceId, resourceId),
        eq(inboxItems.actionable, false),
        isNull(inboxItems.readAt),
        only?.groupAnchor ? sql`${inboxItems.groupKey} LIKE ${groupAnchorPattern(only.groupAnchor)}` : undefined,
        only ? typeFilter(only.types) : undefined,
      ),
    )
    .returning({ id: inboxItems.id })
  return rows.length
}

export async function markAnchorItemsRead(
  organizationId: string,
  recipientUserId: string,
  resourceType: ShareableResourceType,
  resourceId: string,
  anchorId: string,
  types: InboxTypeScope,
): Promise<number> {
  const db = getDb()
  const rows = await db
    .update(inboxItems)
    .set(markReadValues())
    .where(
      and(
        eq(inboxItems.organizationId, organizationId),
        eq(inboxItems.recipientUserId, recipientUserId),
        eq(inboxItems.resourceType, resourceType),
        eq(inboxItems.resourceId, resourceId),
        eq(inboxItems.anchorId, anchorId),
        eq(inboxItems.actionable, false),
        isNull(inboxItems.readAt),
        typeFilter(types),
        foldedOnItsAnchor(),
      ),
    )
    .returning({ id: inboxItems.id })
  return rows.length
}

export async function archiveInboxItemsOfType(
  organizationId: string,
  type: InboxItemType,
  options: { exceptAnchorId?: string } = {},
): Promise<number> {
  const db = getDb()
  const rows = await db
    .update(inboxItems)
    .set({ archivedAt: new Date() })
    .where(
      and(
        eq(inboxItems.organizationId, organizationId),
        inArray(inboxItems.type, storedInboxTypesOf([type])),
        isNull(inboxItems.archivedAt),
        options.exceptAnchorId === undefined
          ? undefined
          : or(isNull(inboxItems.anchorId), ne(inboxItems.anchorId, options.exceptAnchorId)),
      ),
    )
    .returning({ id: inboxItems.id })
  return rows.length
}
