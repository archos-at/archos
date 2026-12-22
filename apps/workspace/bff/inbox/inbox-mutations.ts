import 'server-only'
import { BadRequestError, NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { publishToUser } from '@/lib/events/bus'
import type { ShareableResourceType } from '@/lib/db/schema/resource-shares'
import { MARKS_SET_GROUP_ANCHOR, REVISION_INBOX_TYPES } from './registry'
import {
  archiveAllInboxItems,
  archiveInboxItem,
  markAllInboxItemsRead,
  markAnchorItemsRead,
  markInboxItemsRead,
  markInboxItemsUnread,
  markInboxNewsRead,
  markResourceItemsRead,
  snoozeInboxItem,
  unarchiveInboxItem,
  unarchiveInboxItemsArchivedAt,
  unsnoozeInboxItem,
} from './repository'
import { enqueueInboxReturn } from './inbox-return'
import { SNOOZE_MAX_DAYS } from './inbox-state'
import { countBadgeAcross, lanesFor, mutateAcross, type InboxLane } from './inbox-lanes'
import type { InboxArchiveAllResult, InboxMutationResult } from './types'

async function publishPending(
  session: AuthorizedSession,
  lanes: readonly InboxLane[],
  affected: number,
): Promise<InboxMutationResult> {
  const { pending, unread } = await countBadgeAcross(session, lanes)
  await publishToUser(session.userId, { kind: 'inbox.changed', pending, unread })
  return { affected, pending }
}

export async function markRead(
  session: AuthorizedSession,
  itemIds: readonly string[],
): Promise<InboxMutationResult> {
  const lanes = await lanesFor(session)
  const affected = await mutateAcross(session, lanes, (lane) =>
    markInboxItemsRead(lane.organizationId, session.userId, [...itemIds], lane.types),
  )
  return publishPending(session, lanes, affected)
}

export async function markAllRead(session: AuthorizedSession): Promise<InboxMutationResult> {
  const lanes = await lanesFor(session)
  const affected = await mutateAcross(session, lanes, (lane) =>
    markAllInboxItemsRead(lane.organizationId, session.userId, lane.types),
  )
  return publishPending(session, lanes, affected)
}

export async function markNewsRead(session: AuthorizedSession, upTo: string): Promise<InboxMutationResult> {
  const lanes = await lanesFor(session)
  const affected = await mutateAcross(session, lanes, (lane) => markInboxNewsRead(lane.organizationId, session.userId, new Date(upTo), lane.types))
  return publishPending(session, lanes, affected)
}

export async function archiveAll(session: AuthorizedSession, only: { newsUpTo?: string; itemIds?: readonly string[] } = {}): Promise<InboxArchiveAllResult> {
  const lanes = await lanesFor(session)
  const at = new Date()
  const affected = await mutateAcross(session, lanes, (lane) =>
    archiveAllInboxItems(lane.organizationId, session.userId, lane.types, at, {
      ...(only.newsUpTo && { newsUpTo: new Date(only.newsUpTo) }),
      ...(only.itemIds && { itemIds: only.itemIds }),
    }),
  )
  return { ...(await publishPending(session, lanes, affected)), archivedAt: at.toISOString() }
}

export async function unarchiveAll(session: AuthorizedSession, archivedAt: string): Promise<InboxMutationResult> {
  const lanes = await lanesFor(session)
  const at = new Date(archivedAt)
  const restored = await mutateAcross(session, lanes, (lane) =>
    unarchiveInboxItemsArchivedAt(lane.organizationId, session.userId, lane.types, at),
  )
  return publishPending(session, lanes, restored)
}

export async function archiveItem(session: AuthorizedSession, itemId: string): Promise<InboxMutationResult> {
  const lanes = await lanesFor(session)
  const archived = await mutateAcross(session, lanes, async (lane) =>
    (await archiveInboxItem(lane.organizationId, session.userId, itemId, lane.types)) ? 1 : 0,
  )
  if (archived === 0) throw new NotFoundError()
  return publishPending(session, lanes, archived)
}

export async function snoozeItem(session: AuthorizedSession, itemId: string, until: string): Promise<InboxMutationResult> {
  const returns = new Date(until)
  const furthest = Date.now() + SNOOZE_MAX_DAYS * 24 * 60 * 60 * 1000
  if (returns.getTime() <= Date.now() || returns.getTime() > furthest) {
    throw new BadRequestError(`An item is postponed to a moment ahead, at most ${SNOOZE_MAX_DAYS} days away`)
  }
  const lanes = await lanesFor(session)
  const postponed = await mutateAcross(session, lanes, async (lane) => {
    if (!(await snoozeInboxItem(lane.organizationId, session.userId, itemId, returns, lane.types))) return 0
    await enqueueInboxReturn({ organizationId: lane.organizationId, recipientUserId: session.userId, itemId, until: returns })
    return 1
  })
  if (postponed === 0) throw new NotFoundError()
  return publishPending(session, lanes, postponed)
}

export async function unsnoozeItem(session: AuthorizedSession, itemId: string): Promise<InboxMutationResult> {
  const lanes = await lanesFor(session)
  const returned = await mutateAcross(session, lanes, async (lane) =>
    (await unsnoozeInboxItem(lane.organizationId, session.userId, itemId, lane.types)) ? 1 : 0,
  )
  if (returned === 0) throw new NotFoundError()
  return publishPending(session, lanes, returned)
}

export async function markUnread(
  session: AuthorizedSession,
  itemIds: readonly string[],
): Promise<InboxMutationResult> {
  const lanes = await lanesFor(session)
  const affected = await mutateAcross(session, lanes, (lane) =>
    markInboxItemsUnread(lane.organizationId, session.userId, [...itemIds], lane.types),
  )
  return publishPending(session, lanes, affected)
}

export async function unarchiveItem(session: AuthorizedSession, itemId: string): Promise<InboxMutationResult> {
  const lanes = await lanesFor(session)
  const restored = await mutateAcross(session, lanes, async (lane) =>
    (await unarchiveInboxItem(lane.organizationId, session.userId, itemId, lane.types)) ? 1 : 0,
  )
  if (restored === 0) throw new NotFoundError()
  return publishPending(session, lanes, restored)
}

export async function markResourceItemsReadFor(
  session: AuthorizedSession,
  resourceType: ShareableResourceType,
  resourceId: string,
): Promise<InboxMutationResult> {
  const affected = await markResourceItemsRead(
    session.organizationId,
    session.userId,
    resourceType,
    resourceId,
  )
  return publishPending(session, await lanesFor(session), affected)
}

export async function markAnchorItemsReadFor(
  session: AuthorizedSession,
  resourceType: ShareableResourceType,
  resourceId: string,
  anchorId: string,
): Promise<InboxMutationResult> {
  const lanes = await lanesFor(session)
  const affected = await mutateAcross(session, lanes, (lane) =>
    markAnchorItemsRead(lane.organizationId, session.userId, resourceType, resourceId, anchorId, lane.types),
  )
  if (affected === 0) return { affected, pending: (await countBadgeAcross(session, lanes)).pending }
  return publishPending(session, lanes, affected)
}

/** The person opened the document: its rows telling of a new Fassung are read, and nothing anchored on its Anmerkungen. */
export async function markRevisionReadFor(session: AuthorizedSession, documentId: string): Promise<InboxMutationResult> {
  const lanes = await lanesFor(session)
  const affected = await mutateAcross(session, lanes, (lane) =>
    markResourceItemsRead(lane.organizationId, session.userId, 'document', documentId, {
      types: lane.types.filter((type) => REVISION_INBOX_TYPES.includes(type)),
    }),
  )
  if (affected === 0) return { affected, pending: (await countBadgeAcross(session, lanes)).pending }
  return publishPending(session, lanes, affected)
}

export async function markMarksSetReadFor(
  session: AuthorizedSession,
  resourceType: ShareableResourceType,
  resourceId: string,
): Promise<InboxMutationResult> {
  const lanes = await lanesFor(session)
  const affected = await mutateAcross(session, lanes, (lane) =>
    markResourceItemsRead(lane.organizationId, session.userId, resourceType, resourceId, {
      groupAnchor: MARKS_SET_GROUP_ANCHOR,
      types: lane.types,
    }),
  )
  if (affected === 0) return { affected, pending: (await countBadgeAcross(session, lanes)).pending }
  return publishPending(session, lanes, affected)
}
