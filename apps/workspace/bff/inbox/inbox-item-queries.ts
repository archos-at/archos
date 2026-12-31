import 'server-only'
import { and, asc, desc, eq, getTableColumns, gte, inArray, isNotNull, isNull, lte, notInArray, or, sql, type SQLWrapper } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import type { DayInZone } from '@/lib/day-bound'
import { fromDayOn, isNotTrue } from '@/lib/db/predicates'
import { conversations } from '@/lib/db/schema/conversations'
import { documents } from '@/lib/db/schema/documents'
import { inboxItems, type InboxItem, type InboxItemType } from '@/lib/db/schema/inbox'
import type { ShareableResourceType } from '@/lib/db/schema/resource-shares'
import { canonicalItem, canonicalRows } from './canonical-rows'
import { doneAt, foldedOnItsAnchor, type InboxTypeScope, isIn, typeFilter } from './inbox-item-predicates'
import { INBOX_LIST_LIMIT, isDone, isListedByKey, storedInboxTypesOf, type InboxBadgeCounts, type InboxCounts, type InboxListFilter } from './types'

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
  among?: readonly string[],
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
        among ? inArray(inboxItems.recipientUserId, [...among]) : undefined,
      ),
    )
    .orderBy(inboxItems.createdAt)
  return rows.map((row) => row.recipientUserId)
}

export async function openAskersOfGroup(organizationId: string, groupKey: string): Promise<string[]> {
  const rows = await getDb()
    .selectDistinct({ askedBy: inboxItems.askedBy })
    .from(inboxItems)
    .where(and(eq(inboxItems.organizationId, organizationId), eq(inboxItems.groupKey, groupKey), isNotNull(inboxItems.askedBy), isNull(inboxItems.resolvedAt), isNull(inboxItems.inertAt)))
  return rows.flatMap(({ askedBy }) => askedBy ?? [])
}

export interface InboxCursor {
  micros: string
  id: string
  /** The key the last row was listed under before its time: the due day of what waits, the return of what was postponed. */
  due?: string
}

export type ListedInboxItem = InboxItem & { listedAtMicros?: string; listedDue?: string }

export interface ListInboxOptions {
  filter?: InboxListFilter
  cursor?: InboxCursor | null
  limit?: number
  projectId?: string
  since?: DayInZone | null
  types: InboxTypeScope
}

const NO_DUE_DAY = '9999-12-31'

const listedDue = sql<string>`(case when ${inboxItems.payload}->>'dueOn' ~ '^\\d{4}-\\d{2}-\\d{2}$' then ${inboxItems.payload}->>'dueOn' else ${sql.raw(`'${NO_DUE_DAY}'`)} end) collate "C"`

const listedReturn = sql<string>`(to_char(${inboxItems.snoozedUntil} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US')) collate "C"`

const listedAt = (filter: InboxListFilter): SQLWrapper => (isDone(filter) ? doneAt : inboxItems.updatedAt)

function filterPredicate(filter: InboxListFilter) {
  switch (filter) {
    case 'pending':
    case 'requests':
      return isIn('todo')
    case 'news':
      return isIn('news')
    case 'unread':
      return and(or(isIn('todo'), isIn('news')), isNull(inboxItems.readAt))
    case 'later':
      return isIn('later')
    case 'done':
    case 'archived':
      return isIn('done')
    case 'all':
      return isNotTrue(isIn('done'))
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
  const { filter = 'all', cursor = null, limit = INBOX_LIST_LIMIT, types, projectId, since } = options
  const key = isListedByKey(filter) ? (filter === 'later' ? listedReturn : listedDue) : null
  const at = listedAt(filter)
  const listedAtMicros = sql<string>`(extract(epoch from ${at}) * 1000000)::bigint::text`
  const olderThanCursor =
    cursor &&
    sql`(${at}, ${inboxItems.id}) < (timestamptz 'epoch' + ${cursor.micros}::bigint * interval '1 microsecond', ${cursor.id}::uuid)`
  const afterCursor =
    olderThanCursor && key
      ? sql`(${key} > ${cursor.due ?? NO_DUE_DAY} or (${key} = ${cursor.due ?? NO_DUE_DAY} and ${olderThanCursor}))`
      : olderThanCursor
  const db = getDb()
  return canonicalRows(db
    .select({ ...getTableColumns(inboxItems), listedAtMicros, ...(key && { listedDue: key }) })
    .from(inboxItems)
    .where(
      and(
        eq(inboxItems.organizationId, organizationId),
        eq(inboxItems.recipientUserId, recipientUserId),
        filterPredicate(filter),
        typeFilter(types),
        projectId ? projectScopePredicate(organizationId, projectId) : undefined,
        since ? fromDayOn(at, since) : undefined,
        afterCursor ?? undefined,
      ),
    )
    .orderBy(...(key ? [asc(key)] : []), desc(at), desc(inboxItems.id))
    .limit(limit))
}

const unreadNews = () => and(isIn('news'), isNull(inboxItems.readAt))

const mattersOf = (condition: SQLWrapper | undefined) => sql<number>`count(distinct coalesce(${inboxItems.matterKey}, ${inboxItems.groupKey})) filter (where ${condition})`

/** What nobody in particular asked for, the office's agent asks for: together it counts as one who waits. */
const askersOf = (condition: SQLWrapper | undefined) => sql<number>`count(distinct coalesce(${inboxItems.askedBy}, '')) filter (where ${condition})`

export async function countInboxBadge(
  organizationId: string,
  recipientUserId: string,
  types: InboxTypeScope,
): Promise<InboxBadgeCounts> {
  const db = getDb()
  const [row] = await db
    .select({ pending: askersOf(isIn('todo')), unread: mattersOf(unreadNews()) })
    .from(inboxItems)
    .where(
      and(
        eq(inboxItems.organizationId, organizationId),
        eq(inboxItems.recipientUserId, recipientUserId),
        isNull(inboxItems.archivedAt),
        or(isIn('todo'), unreadNews()),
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
      requests: mattersOf(isIn('todo')),
      news: mattersOf(isIn('news')),
      unread: mattersOf(unreadNews()),
      later: mattersOf(isIn('later')),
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
  return { requests: Number(row?.requests ?? 0), news: Number(row?.news ?? 0), unread: Number(row?.unread ?? 0), later: Number(row?.later ?? 0) }
}

const REVIEW_REQUEST_TYPES = ['document.review_requested', 'drawing_review.response_requested'] as const satisfies readonly InboxItemType[]
const TASK_RUN_REQUEST_TYPES = ['task_run.waiting'] as const satisfies readonly InboxItemType[]
const ISSUE_REQUEST_TYPES = ['annotation.assigned_to_you'] as const satisfies readonly InboxItemType[]

export interface RequestsByWork {
  reviews: number
  taskRuns: number
  otherRequests: number
}

export async function countRequestsByWork(
  organizationId: string,
  recipientUserId: string,
  { types, projectId }: { types: InboxTypeScope; projectId?: string },
): Promise<RequestsByWork> {
  const named = [...REVIEW_REQUEST_TYPES, ...TASK_RUN_REQUEST_TYPES, ...ISSUE_REQUEST_TYPES]
  const [row] = await getDb()
    .select({
      reviews: mattersOf(typeFilter(REVIEW_REQUEST_TYPES)),
      taskRuns: mattersOf(typeFilter(TASK_RUN_REQUEST_TYPES)),
      otherRequests: mattersOf(notInArray(inboxItems.type, storedInboxTypesOf(named))),
    })
    .from(inboxItems)
    .where(
      and(
        eq(inboxItems.organizationId, organizationId),
        eq(inboxItems.recipientUserId, recipientUserId),
        isIn('todo'),
        typeFilter(types),
        projectId ? projectScopePredicate(organizationId, projectId) : undefined,
      ),
    )
  return { reviews: Number(row?.reviews ?? 0), taskRuns: Number(row?.taskRuns ?? 0), otherRequests: Number(row?.otherRequests ?? 0) }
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

/** Whether the person was told this about the matter and nothing has settled it since, whatever they did with the item. */
export async function holdsUnsettledItemOfMatter(input: {
  organizationId: string
  recipientUserId: string
  type: InboxItemType
  matterKey: string
  variant: string
}): Promise<boolean> {
  const rows = await getDb()
    .select({ id: inboxItems.id })
    .from(inboxItems)
    .where(
      and(
        eq(inboxItems.organizationId, input.organizationId),
        eq(inboxItems.recipientUserId, input.recipientUserId),
        inArray(inboxItems.type, storedInboxTypesOf([input.type])),
        eq(inboxItems.matterKey, input.matterKey),
        sql`${inboxItems.payload}->>'variant' = ${input.variant}`,
        isNull(inboxItems.resolvedAt),
      ),
    )
    .limit(1)
  return rows.length > 0
}

/** Which of these were ever raised, read, done or not, for as long as the inbox keeps them: what must be said only once. */
export async function findRaisedInboxGroupKeys(
  organizationId: string,
  targets: readonly { recipientUserId: string; groupKey: string }[],
): Promise<Set<string>> {
  if (targets.length === 0) return new Set()
  const rows = await getDb()
    .select({ recipientUserId: inboxItems.recipientUserId, groupKey: inboxItems.groupKey })
    .from(inboxItems)
    .where(
      and(
        eq(inboxItems.organizationId, organizationId),
        or(...targets.map((target) => and(eq(inboxItems.recipientUserId, target.recipientUserId), eq(inboxItems.groupKey, target.groupKey)))),
      ),
    )
  return new Set(rows.map((row) => `${row.recipientUserId}\n${row.groupKey}`))
}
