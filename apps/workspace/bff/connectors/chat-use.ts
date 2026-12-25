import 'server-only'
import { and, eq } from 'drizzle-orm'
import { ConversationNotCreatedError, NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { lockOwnersChat, markPersonalUse, type PersonalUseRequest } from '@/lib/conversations/personal-use'
import { requireSavableConversation } from '@/lib/conversations/savable-conversation'
import { getDb } from '@/lib/db'
import type { DbExecutor } from '@/lib/db/executor'
import { connectorChatSwitches } from '@/lib/db/schema/connectors'
import { memberConnectorsAllowed } from '@/lib/organizations/member-connectors'
import { requireResourceAccess } from '@/lib/sharing/access'
import { requireConnectors } from './feature'
import { iconPathOf, isPaused, selectStandings } from './repository'
import type { ConnectorChatState, ConnectorChatSwitch } from './wire'

type OwnChat = { projectId: string | null }

function inOwnChat(use: PersonalUseRequest, then: (tx: DbExecutor) => Promise<void> = async () => undefined): Promise<OwnChat | null> {
  const held = getDb().transaction(async (tx) => {
    const chat = await lockOwnersChat(tx, use)
    if (chat) await then(tx)
    return chat
  })
  return held.catch((error: unknown) => {
    if (error instanceof NotFoundError) return null
    throw error
  })
}

/** The chat, if the person alone reads it. */
export const ownChat = (use: PersonalUseRequest): Promise<OwnChat | null> => inOwnChat(use)

/** Holds the chat to its owner from here on, if it is theirs alone. */
export async function admitConnectorUse(use: PersonalUseRequest): Promise<boolean> {
  return (await inOwnChat(use, (tx) => markPersonalUse(tx, use.organizationId, use.conversationId, 'connectors'))) !== null
}

export async function connectorsSwitchedOff({ organizationId, userId, conversationId }: PersonalUseRequest): Promise<Set<string>> {
  const rows = await getDb()
    .select({ connectorId: connectorChatSwitches.connectorId })
    .from(connectorChatSwitches)
    .where(
      and(
        eq(connectorChatSwitches.organizationId, organizationId),
        eq(connectorChatSwitches.userId, userId),
        eq(connectorChatSwitches.conversationId, conversationId),
      ),
    )
  return new Set(rows.map((row) => row.connectorId))
}

export interface ConnectorHere {
  id: string
  name: string
  icon: string | null
  signedIn: boolean
  on: boolean
}

/** The connectors a person can use in a chat: none that the office paused, and which of them they switched off there. */
export async function connectorsHere(use: PersonalUseRequest): Promise<ConnectorHere[]> {
  const [standings, membersMayAdd, off] = await Promise.all([
    selectStandings(use),
    memberConnectorsAllowed(use.organizationId),
    connectorsSwitchedOff(use),
  ])
  return standings
    .filter((standing) => !isPaused(standing, membersMayAdd))
    .map(({ id, name, status, iconVersion }) => ({ id, name, icon: iconPathOf(id, iconVersion), signedIn: status === 'signed_in', on: !off.has(id) }))
}

async function requireOpenChat(session: AuthorizedSession, conversationId: string): Promise<void> {
  try {
    await requireResourceAccess(session, 'conversation', conversationId, 'viewer')
  } catch (error) {
    if (error instanceof NotFoundError) await requireSavableConversation(session.organizationId, conversationId)
    throw error
  }
}

const personalUseIn = (session: AuthorizedSession, conversationId: string): PersonalUseRequest => ({
  organizationId: session.organizationId,
  userId: session.userId,
  conversationId,
})

async function stateOf(use: PersonalUseRequest): Promise<ConnectorChatState> {
  return { connectors: (await connectorsHere(use)).map(({ id, name, icon, on }) => ({ id, name, icon, on })) }
}

export async function connectorsInChat(session: AuthorizedSession, conversationId: string): Promise<ConnectorChatState> {
  requireConnectors(session)
  await requireOpenChat(session, conversationId).catch((error: unknown) => {
    if (!(error instanceof ConversationNotCreatedError)) throw error
  })
  return stateOf(personalUseIn(session, conversationId))
}

export async function switchConnectorInChat(
  session: AuthorizedSession,
  conversationId: string,
  { connectorId, on }: ConnectorChatSwitch,
): Promise<ConnectorChatState> {
  requireConnectors(session)
  await requireOpenChat(session, conversationId)
  const use = personalUseIn(session, conversationId)
  if (!(await connectorsHere(use)).some(({ id }) => id === connectorId)) throw new NotFoundError('Connector not found')
  const row = { ...use, connectorId }
  if (on) {
    await getDb()
      .delete(connectorChatSwitches)
      .where(
        and(
          eq(connectorChatSwitches.organizationId, row.organizationId),
          eq(connectorChatSwitches.userId, row.userId),
          eq(connectorChatSwitches.conversationId, row.conversationId),
          eq(connectorChatSwitches.connectorId, connectorId),
        ),
      )
  } else {
    await getDb().insert(connectorChatSwitches).values(row).onConflictDoNothing()
  }
  return stateOf(personalUseIn(session, conversationId))
}
