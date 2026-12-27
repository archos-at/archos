import 'server-only'
import { decisionAllowsPersonalShelf } from '@/lib/conversations/personal-shelf-use'
import { actingDoorOf, callDoorOf, type CallOrigin } from './call-origin'

export function ownShelfReadable(origin: CallOrigin): boolean {
  const door = callDoorOf(origin)
  if (door === 'mcp') return true
  const { principal } = origin
  if (door === 'a2a' || door === 'platform' || principal.credential !== 'turn') return false
  return decisionAllowsPersonalShelf(principal.decision ?? null, {
    organizationId: principal.session.organizationId,
    conversationId: principal.conversationId ?? '',
    userId: principal.session.userId,
  })
}

/** What every operation run for a caller is told of it, the reads behind an answer included. */
export function reachOf(origin: CallOrigin) {
  return { ...actingDoorOf(origin), ownShelfReadable: ownShelfReadable(origin) }
}
