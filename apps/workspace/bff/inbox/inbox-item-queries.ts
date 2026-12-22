import 'server-only'
import { and, asc, desc, eq, getTableColumns, gte, inArray, isNotNull, isNull, lte, or, sql, type SQL, type SQLWrapper } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { conversations } from '@/lib/db/schema/conversations'
import { documents } from '@/lib/db/schema/documents'
import { isNotTrue } from '@/lib/db/predicates'
import { inboxItems, type InboxItem, type InboxItemType } from '@/lib/db/schema/inbox'
import type { ShareableResourceType } from '@/lib/db/schema/resource-shares'
import { canonicalItem, canonicalRows } from './canonical-rows'
import { foldedOnItsAnchor, type InboxTypeScope, typeFilter } from './inbox-item-predicates'
import { canonicalInboxType, INBOX_LIST_LIMIT, listsWaiting, storedInboxTypesOf, type InboxBadgeCounts, type InboxCounts, type InboxListFilter } from './types'

export async function findInboxItemForRecipient(
  organizationId: string,
  recipientUserId: string,
  itemId: string,
): Promise<InboxItem | null> {
  const [row] = await getDb()
    .select()
    .from(inboxItems)
    .where(
      and(
        eq(inboxItems.id, itemId),
        eq(inboxItems.organizationId, organizationId),
        eq(inboxItems.recipientUserId, recipientUserId),
      ),
    )
    .limit(1)
  return row ? canonicalItem(row) : null
}

export async function listTouchedOfType(
  organizationId: string,
  recipientUserId: string,
  type: InboxItemType,
  window: { from: Date; to: Date },
  limit: number,
): Promise<InboxItem[]> {
  return canonicalRows(getDb()
    .select()
    .from(inboxItems)
    .where(
      and(
        eq(inboxItems.organizationId, organizationId),
        eq(inboxItems.recipientUserId, recipientUserId),
        inArray(inboxItems.type, storedInboxTypesOf([type])),
        gte(inboxItems.updatedAt, window.from),
        lte(inboxItems.updatedAt, window.to),
      ),
    )
    .orderBy(desc(inboxItems.updatedAt))
    .limit(limit))
}

export async function recipientsHoldingGroup(
  organizationId: string,
  groupKey: string,
  recipientUserIds: readonly string[],
): Promise<Set<string>> {
  if (recipientUserIds.length === 0) return new Set()
  const db = getDb()
  const rows = await db
    .select({ recipientUserId: inboxItems.recipientUserId })
    .from(inboxItems)
    .where(
      and(
        eq(inboxItems.organizationId, organizationId),
        eq(inboxItems.groupKey, groupKey),
        inArray(inboxItems.recipientUserId, [...recipientUserIds]),
      ),
    )
  return new Set(rows.map((row) => row.recipientUserId))
}

export async function readGroupPayloads(
  organizationId: string,
  targets: readonly { recipientUserId: string; groupKey: string }[],
): Promise<Map<string, Record<string, unknown>>> {
  if (targets.length === 0) return new Map()
  const rows = await getDb()
    .select({ recipientUserId: inboxItems.recipientUserId, groupKey: inboxItems.groupKey, payload: inboxItems.payload })
    .from(inboxItems)
    .where(
      and(
        eq(inboxItems.organizationId, organizationId),
        or(
          ...targets.map((target) =>
            and(eq(inboxItems.recipientUserId, target.recipientUserId), eq(inboxItems.groupKey, target.groupKey)),
          ),
        ),
      ),
    )
    .limit(targets.length)
  return new Map(rows.map((row) => [`${row.recipientUserId}\n${row.groupKey}`, row.payload ?? {}]))
}

export async function openRecipientsOfGroup(
  organizationId: string,
  groupKey: string,
  limit = 50,
): Promise<string[]> {
  const db = getDb()
  const rows = await db
    .select({ recipientUserId: inboxItems.recipientUserId })
    .from(inboxItems)
    .where(
      and(
        eq(inboxItems.organizationId, organizationId),
        eq(inboxItems.groupKey, groupKey),
        isNull(inboxItems.resolvedAt),
        isNull(inboxItems.inertAt),
      ),
    )
    .orderBy(inboxItems.createdAt)
    .limit(limit)
  return rows.map((row) => row.recipientUserId)
}

export interface InboxCursor {
  micros: string
  id: string
  /** The due day the last row was listed under; only a list of what waits has one. */
  due?: string
}

export type ListedInboxItem = InboxItem & { listedAtMicros?: string; listedDue?: string }

export interface ListInboxOptions {
  filter?: InboxListFilter
  cursor?: InboxCursor | null
  limit?: number
  projectId?: string
  types: InboxTypeScope
}

const NO_DUE_DAY = '9999-12-31'

const listedDue = sql<string>`(case when ${inboxItems.payload}->>'dueOn' ~ '^\\d{4}-\\d{2}-\\d{2}$' then ${inboxItems.payload}->>'dueOn' else ${sql.raw(`'${NO_DUE_DAY}'`)} end) collate "C"`

const listedAtMicros = sql<string>`(extract(epoch from ${inboxItems.updatedAt}) * 1000000)::bigint::text`

function filterPredicate(filter: InboxListFilter) {
  switch (filter) {
    case 'pending':
    case 'requests':
      return and(isNull(inboxItems.archivedAt), waitingPredicate())
    case 'news':
      return and(isNull(inboxItems.archivedAt), isNotTrue(waitingPredicate()))
    case 'unread':
      return and(isNull(inboxItems.archivedAt), unreadPredicate())
    case 'archived':
      return isNotNull(inboxItems.archivedAt)
    case 'all':
      return isNull(inboxItems.archivedAt)
  }
}

function projectScopePredicate(organizationId: string, projectId: string) {
  return or(
    and(eq(inboxItems.resourceType, 'project'), eq(inboxItems.resourceId, projectId)),
    and(
      eq(inboxItems.resourceType, 'conversation'),
      sql`exists (select 1 from ${conversations} where ${conversations.id} = ${inboxItems.resourceId} and ${conversations.projectId} = ${projectId} and ${conversations.organizationId} = ${organizationId})`,
    ),
    and(
      eq(inboxItems.resourceType, 'document'),
      sql`exists (select 1 from ${documents} where ${documents.id}::text = ${inboxItems.resourceId} and ${documents.projectId} = ${projectId} and ${documents.organizationId} = ${organizationId})`,
    ),
  )
}

export async function listInboxItems(
  organizationId: string,
  recipientUserId: string,
  options: ListInboxOptions,
): Promise<ListedInboxItem[]> {
  const { filter = 'all', cursor = null, limit = INBOX_LIST_LIMIT, types, projectId } = options
  const byDueDay = listsWaiting(filter)
  const olderThanCursor =
    cursor &&
    sql`(${inboxItems.updatedAt}, ${inboxItems.id}) < (timestamptz 'epoch' + ${cursor.micros}::bigint * interval '1 microsecond', ${cursor.id}::uuid)`
  const afterCursor =
    olderThanCursor && byDueDay
      ? sql`(${listedDue} > ${cursor.due ?? NO_DUE_DAY} or (${listedDue} = ${cursor.due ?? NO_DUE_DAY} and ${olderThanCursor}))`
      : olderThanCursor
  const db = getDb()
  return canonicalRows(db
    .select({ ...getTableColumns(inboxItems), listedAtMicros, ...(byDueDay && { listedDue }) })
    .from(inboxItems)
    .where(
      and(
        eq(inboxItems.organizationId, organizationId),
        eq(inboxItems.recipientUserId, recipientUserId),
        filterPredicate(filter),
        typeFilter(types),
        projectId ? projectScopePredicate(organizationId, projectId) : undefined,
        afterCursor ?? undefined,
      ),
    )
    .orderBy(...(byDueDay ? [asc(listedDue)] : []), desc(inboxItems.updatedAt), desc(inboxItems.id))
    .limit(limit))
}

/** The one definition of what waits for a person; the news is what it leaves over. */
function waitingPredicate(): SQL {
  return sql`(${inboxItems.inertAt} is null and ${inboxItems.actionable} and ${inboxItems.resolvedAt} is null)`
}

function unreadPredicate() {
  return and(isNull(inboxItems.inertAt), isNull(inboxItems.readAt))
}

const unreadNewsPredicate = () => and(unreadPredicate(), isNotTrue(waitingPredicate()))

const countOf = (condition: SQLWrapper | undefined) => sql<number>`count(*) filter (where ${condition})`

export async function countInboxBadge(
  organizationId: string,
  recipientUserId: string,
  types: InboxTypeScope,
): Promise<InboxBadgeCounts> {
  const db = getDb()
  const [row] = await db
    .select({ pending: countOf(waitingPredicate()), unread: countOf(unreadNewsPredicate()) })
    .from(inboxItems)
    .where(
      and(
        eq(inboxItems.organizationId, organizationId),
        eq(inboxItems.recipientUserId, recipientUserId),
        isNull(inboxItems.archivedAt),
        or(waitingPredicate(), unreadPredicate()),
        typeFilter(types),
      ),
    )
  return { pending: Number(row?.pending ?? 0), unread: Number(row?.unread ?? 0) }
}

export async function countInboxFilters(
  organizationId: string,
  recipientUserId: string,
  types: InboxTypeScope,
): Promise<InboxCounts> {
  const db = getDb()
  const [row] = await db
    .select({
      requests: countOf(waitingPredicate()),
      news: countOf(isNotTrue(waitingPredicate())),
      unread: countOf(unreadNewsPredicate()),
    })
    .from(inboxItems)
    .where(
      and(
        eq(inboxItems.organizationId, organizationId),
        eq(inboxItems.recipientUserId, recipientUserId),
        isNull(inboxItems.archivedAt),
        typeFilter(types),
      ),
    )
  return { requests: Number(row?.requests ?? 0), news: Number(row?.news ?? 0), unread: Number(row?.unread ?? 0) }
}

export const UNREAD_ANCHORS_LIMIT = 500

export async function listUnreadAnchors(
  organizationId: string,
  recipientUserId: string,
  resourceType: ShareableResourceType,
  resourceId: string,
  types: InboxTypeScope,
): Promise<string[]> {
  const db = getDb()
  const rows = await db
    .selectDistinct({ anchorId: inboxItems.anchorId })
    .from(inboxItems)
    .where(
      and(
        eq(inboxItems.organizationId, organizationId),
        eq(inboxItems.recipientUserId, recipientUserId),
        eq(inboxItems.resourceType, resourceType),
        eq(inboxItems.resourceId, resourceId),
        isNotNull(inboxItems.anchorId),
        eq(inboxItems.actionable, false),
        isNull(inboxItems.readAt),
        isNull(inboxItems.archivedAt),
        isNull(inboxItems.inertAt),
        typeFilter(types),
        foldedOnItsAnchor(),
      ),
    )
    .limit(UNREAD_ANCHORS_LIMIT)
  return rows.flatMap((row) => (row.anchorId ? [row.anchorId] : []))
}

export async function findLiveInboxGroupKeys(
  organizationId: string,
  targets: readonly { recipientUserId: string; groupKey: string }[],
): Promise<Set<string>> {
  if (targets.length === 0) return new Set()
  const db = getDb()
  const rows = await db
    .select({ recipientUserId: inboxItems.recipientUserId, groupKey: inboxItems.groupKey })
    .from(inboxItems)
    .where(
      and(
        eq(inboxItems.organizationId, organizationId),
        isNull(inboxItems.archivedAt),
        or(
          ...targets.map((target) =>
            and(
              eq(inboxItems.recipientUserId, target.recipientUserId),
              eq(inboxItems.groupKey, target.groupKey),
            ),
          ),
        ),
      ),
    )
  return new Set(rows.map((row) => `${row.recipientUserId}\n${row.groupKey}`))
}

export async function listInboxTypesForRecipient(
  organizationId: string,
  recipientUserId: string,
): Promise<InboxItemType[]> {
  const db = getDb()
  const rows = await db
    .selectDistinct({ type: inboxItems.type })
    .from(inboxItems)
    .where(
      and(
        eq(inboxItems.organizationId, organizationId),
        eq(inboxItems.recipientUserId, recipientUserId),
        isNull(inboxItems.archivedAt),
      ),
    )
  return rows.map((row) => canonicalInboxType(row.type) as InboxItemType)
}
