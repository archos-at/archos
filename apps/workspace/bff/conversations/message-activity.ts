import 'server-only'
import type { Message } from '@/lib/db/schema/messages'
import type { ResourceVisibility } from '@/lib/db/schema/resource-shares'
import { publishToUsers } from '@/lib/events/bus'
import { inboxGroupKey } from '@/lib/inbox/registry'
import { emitInboxItems } from '@/lib/inbox/service'
import { isShared } from '@/lib/sharing/access'
import { countGrantsForResource } from '@/lib/sharing/repository'
import { resolveParticipants } from '@/lib/sharing/service'
import { findConversationInOrg } from './repository'

interface FanOutInput {
  shared?: boolean
  organizationId: string
  conversationId: string
  visibility: ResourceVisibility
  actorUserId: string | null
  /** Whose chat it is: a chat nobody else is in still tells its owner's other pages and devices. */
  ownerUserId: string
  rows: Message[]
  turnStartedFor: readonly string[]
  emitAmbient: boolean
  title?: string | null
}

type ChatPeople = Pick<FanOutInput, 'shared' | 'organizationId' | 'conversationId' | 'visibility' | 'ownerUserId'>

const isSharedChat = async ({ shared, visibility, conversationId }: ChatPeople): Promise<boolean> =>
  shared ?? isShared(visibility, visibility === 'private' ? await countGrantsForResource('conversation', conversationId) : 0)

/** A message everybody already has now says more, such as the answer to its question. */
export async function announceChangedMessage(input: ChatPeople & { row: Message }): Promise<void> {
  const { organizationId, conversationId, ownerUserId, row } = input
  try {
    const people = (await isSharedChat(input))
      ? await resolveParticipants(organizationId, 'conversation', conversationId)
      : [ownerUserId]
    await publishToUsers(people, { kind: 'conversation.message', conversationId, authorUserId: row.authorUserId, messageId: row.id })
  } catch (error) {
    console.warn('[conversations] announcing a changed message failed (non-fatal):', error)
  }
}

export async function fanOutMessageActivity(input: FanOutInput): Promise<void> {
  const { organizationId, conversationId, actorUserId } = input
  if (input.rows.length === 0) return

  try {
    if (!(await isSharedChat(input))) {
      for (const row of input.rows) {
        await publishToUsers([input.ownerUserId], { kind: 'conversation.message', conversationId, authorUserId: row.authorUserId, messageId: row.id })
      }
      return
    }

    const participants = await resolveParticipants(organizationId, 'conversation', conversationId)
    if (participants.length === 0) return

    for (const row of input.rows) {
      await publishToUsers(participants, {
        kind: 'conversation.message',
        conversationId,
        authorUserId: row.authorUserId,
        messageId: row.id,
      })
      if (input.turnStartedFor.includes(row.id)) {
        await publishToUsers(participants, {
          kind: 'conversation.turn',
          conversationId,
          phase: 'started',
          actorUserId,
        })
      }
      if (row.role === 'assistant') {
        await publishToUsers(participants, {
          kind: 'conversation.turn',
          conversationId,
          phase: 'ended',
          actorUserId,
        })
      }
    }

    if (!input.emitAmbient) return

    const subject =
      input.title ?? (await findConversationInOrg(conversationId, organizationId))?.title ?? null

    await emitInboxItems(
      participants.map((recipientUserId) => ({
        organizationId,
        recipientUserId,
        type: 'conversation.activity' as const,
        resourceType: 'conversation' as const,
        resourceId: conversationId,
        actorUserId,
        payload: subject ? { subject } : {},
        groupKey: inboxGroupKey('conversation.activity', 'conversation', conversationId),
      }))
    )
  } catch (error) {
    console.warn('[conversations] participant fan-out failed (non-fatal):', error)
  }
}
