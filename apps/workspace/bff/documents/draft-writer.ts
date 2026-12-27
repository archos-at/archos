import 'server-only'
import { getLocale } from '@/i18n/server'
import { actingDoor, actingReaderIsAgent, actingTurn } from '@/lib/agent-api/acting-session'
import { kindOf } from '@/lib/conversation-context/types'
import { ForbiddenError } from '@/lib/api/errors'
import type { ConversationOrigin } from '@/lib/conversations/restricted-egress'
import { NOT_AGENT_OWN } from './lifecycle-types'
import type { ReplaceVersionOptions } from './lifecycle'
import type { DraftBirth } from './version-creation'

export type DraftWriter =
  | { by: 'person' }
  | { by: 'outside-agent' }
  | { by: 'agent'; origin: ConversationOrigin | null }

export async function draftWriter(): Promise<DraftWriter> {
  if (!actingReaderIsAgent()) return { by: 'person' }
  const door = actingDoor()
  if (door && kindOf(door.door, door.sessionSource) === 'external') return { by: 'outside-agent' }
  const turn = actingTurn()
  return { by: 'agent', origin: turn ? { conversationId: turn.conversationId, locale: await getLocale() } : null }
}

export function draftBirthOf(writer: DraftWriter): DraftBirth {
  if (writer.by === 'person') return {}
  if (writer.by === 'outside-agent') return { actingHuman: false, conversationId: null }
  if (!writer.origin) {
    throw new ForbiddenError('The agent opens a draft of its own only in a chat; propose it to the person instead', {
      op: 'create',
      reason: NOT_AGENT_OWN,
    })
  }
  return { actingHuman: false, conversationId: writer.origin.conversationId, origin: writer.origin }
}

export function draftWriteOf(writer: DraftWriter): Partial<ReplaceVersionOptions> {
  if (writer.by === 'person') return { supplier: 'person' }
  if (writer.by === 'outside-agent') return { actingHuman: false, supplier: 'person' }
  return {
    actingHuman: false,
    supplier: 'agent',
    agentOwnOnly: true,
    ...(writer.origin ? { origin: writer.origin } : {}),
  }
}
