import 'server-only'
import type { AuthorizedSession, UserSession } from '@/lib/auth/types'
import { isCollaborationEnabled, isDecisionLogEnabled } from '@/lib/authz/feature-flags'
import { getPlatformOrganizationId, hasPlatformPermission } from '@/lib/authz/platform'
import type { InboxItemType } from '@/lib/db/schema/inbox'
import { withTenant } from '@/lib/db/tenant-context'
import { countInboxFilters, countInboxBadge, countRequestsByWork, type RequestsByWork } from './repository'
import { PLATFORM_INBOX_PERMISSION, platformInboxTypes, visibleInboxTypes } from './registry'
import type { InboxBadgeCounts, InboxCounts } from './types'

function typesVisibleTo(session: Pick<UserSession, 'featureFlags'>): InboxItemType[] {
  return visibleInboxTypes(isCollaborationEnabled(session), isDecisionLogEnabled(session))
}

export interface InboxLane {
  organizationId: string
  types: InboxItemType[]
}

async function platformLaneFor(session: AuthorizedSession): Promise<InboxLane | null> {
  const types = platformInboxTypes()
  if (types.length === 0) return null
  if (!(await hasPlatformPermission(session, PLATFORM_INBOX_PERMISSION))) return null
  const organizationId = await getPlatformOrganizationId()
  return organizationId ? { organizationId, types } : null
}

export async function lanesFor(session: AuthorizedSession): Promise<InboxLane[]> {
  const tenant: InboxLane = { organizationId: session.organizationId, types: typesVisibleTo(session) }
  const platform = await platformLaneFor(session)
  return platform ? [tenant, platform] : [tenant]
}

export function inLane<T>(session: AuthorizedSession, lane: InboxLane, fn: () => Promise<T>): Promise<T> {
  if (lane.organizationId === session.organizationId) return fn()
  return withTenant({ organizationId: lane.organizationId, userId: session.userId }, fn)
}

export async function countBadgeAcross(session: AuthorizedSession, lanes: readonly InboxLane[]): Promise<InboxBadgeCounts> {
  const counts = await Promise.all(
    lanes.map((lane) => inLane(session, lane, () => countInboxBadge(lane.organizationId, session.userId, lane.types))),
  )
  return counts.reduce((sum, value) => ({ pending: sum.pending + value.pending, unread: sum.unread + value.unread }), { pending: 0, unread: 0 })
}

export async function mutateAcross(
  session: AuthorizedSession,
  lanes: readonly InboxLane[],
  mutate: (lane: InboxLane) => Promise<number>,
): Promise<number> {
  const affected = await Promise.all(lanes.map((lane) => inLane(session, lane, () => mutate(lane))))
  return affected.reduce((sum, value) => sum + value, 0)
}

export async function countFiltersAcross(
  session: AuthorizedSession,
  lanes: readonly InboxLane[],
): Promise<InboxCounts> {
  const counts = await Promise.all(
    lanes.map((lane) =>
      inLane(session, lane, () => countInboxFilters(lane.organizationId, session.userId, lane.types)),
    ),
  )
  return counts.reduce(
    (sum, value) => ({ requests: sum.requests + value.requests, news: sum.news + value.news, unread: sum.unread + value.unread, later: sum.later + value.later }),
    { requests: 0, news: 0, unread: 0, later: 0 },
  )
}

export async function countRequestsAcross(session: AuthorizedSession, projectId?: string): Promise<RequestsByWork> {
  const counts = await Promise.all(
    (await lanesFor(session)).map((lane) =>
      inLane(session, lane, () => countRequestsByWork(lane.organizationId, session.userId, { types: lane.types, projectId })),
    ),
  )
  return counts.reduce((sum, value) => ({
    reviews: sum.reviews + value.reviews,
    taskRuns: sum.taskRuns + value.taskRuns,
    otherRequests: sum.otherRequests + value.otherRequests,
  }))
}
