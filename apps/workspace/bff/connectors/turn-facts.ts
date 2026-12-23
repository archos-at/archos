import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { isConnectorsEnabled } from '@/lib/authz/feature-flags'
import { connectorsHere } from './chat-use'

export interface TurnConnector {
  name: string
  signedIn: boolean
}

/** What the agent is told it can reach in this turn, in a chat the person alone reads. */
export async function connectorsForTurn(session: AuthorizedSession, conversationId: string): Promise<TurnConnector[]> {
  if (!isConnectorsEnabled(session)) return []
  const here = await connectorsHere({ organizationId: session.organizationId, userId: session.userId, conversationId })
  return here.filter(({ on }) => on).map(({ name, signedIn }) => ({ name, signedIn }))
}
