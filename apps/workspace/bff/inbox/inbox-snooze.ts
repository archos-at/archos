import 'server-only'
import { BadRequestError, NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { lanesFor, mutateAcross } from './inbox-lanes'
import { publishPending } from './inbox-mutations'
import { enqueueInboxReturn } from './inbox-return'
import { SNOOZE_MAX_DAYS } from './inbox-state'
import { snoozeInboxItem } from './repository'
import type { InboxMutationResult } from './types'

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
