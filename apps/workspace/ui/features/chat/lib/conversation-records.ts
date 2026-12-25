import type { ChatStore, Conversation } from '../types'

export const updateConversationInList = (
  conversations: Conversation[],
  updatedConversation: Conversation
): Conversation[] => {
  return conversations.map((c) => (c.id === updatedConversation.id ? updatedConversation : c))
}

export const conversationById = (
  { currentConversation, conversations }: { currentConversation: Conversation | null; conversations: readonly Conversation[] },
  conversationId: string
): Conversation | undefined =>
  currentConversation?.id === conversationId
    ? currentConversation
    : conversations.find((conversation) => conversation.id === conversationId)

export const withConversation = (
  state: Pick<ChatStore, 'conversations' | 'currentConversation'>,
  conversation: Conversation
) => {
  const { conversations, currentConversation } = state
  return {
    conversations: updateConversationInList(conversations, conversation),
    ...(currentConversation?.id === conversation.id && { currentConversation: conversation }),
  }
}
