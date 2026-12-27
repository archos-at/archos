import type { Conversation } from '../types'
import { conversationById } from './conversation-records'

export function ownProjectOf(
  state: { currentConversation: Conversation | null; conversations: readonly Conversation[] },
  conversationId: string
): string | undefined {
  return conversationById(state, conversationId)?.projectId ?? undefined
}
