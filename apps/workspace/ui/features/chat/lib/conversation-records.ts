import type { ChatStore, Conversation } from '../types'

export const updateConversationInList = (
  conversations: Conversation[],
  updatedConversation: Conversation
): Conversation[] => {
  return conversations.map((c) => (c.id === updatedConversation.id ? updatedConversation : c))
}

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
