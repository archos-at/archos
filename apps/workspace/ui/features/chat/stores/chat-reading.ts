import type { StateCreator } from 'zustand'
import type { ChatStore, Conversation } from '../types'
import { isConversationOnServer } from '../conversation-on-server'
import { getConversationsClient } from '../lib/conversations-client-access'
import { withoutUnseenAnswer } from '../lib/turn-selectors'

export interface ChatReadingSlice {
  /** The chat in front of the person: on the page, and the page visible. What arrives in it is read as it comes. */
  chatOnScreen: string | null
  showChat: (conversationId: string | null) => void
  /** Tells the server how far the person has read, so the mark goes out on their other devices too. */
  keepReadMark: (conversationId: string, messageId: string) => void
}

const reported = new Map<string, string>()

const seen = (conversation: Conversation): Conversation =>
  conversation.attention?.unread ? { ...conversation, attention: { ...conversation.attention, unread: null } } : conversation

export const createChatReadingSlice: StateCreator<ChatStore, [['zustand/devtools', never]], [], ChatReadingSlice> = (set, get) => ({
  chatOnScreen: null,

  showChat: (conversationId) => {
    const { chatOnScreen, conversations, unseenAnswers } = get()
    if (conversationId === null) {
      if (chatOnScreen !== null) set({ chatOnScreen: null }, false, 'showChat')
      return
    }
    const open = conversations.find((conversation) => conversation.id === conversationId)
    set(
      {
        chatOnScreen: conversationId,
        unseenAnswers: withoutUnseenAnswer(unseenAnswers, conversationId),
        ...(open && seen(open) !== open && { conversations: conversations.map((conversation) => (conversation === open ? seen(open) : conversation)) }),
      },
      false,
      'showChat'
    )
  },

  keepReadMark: (conversationId, messageId) => {
    if (reported.get(conversationId) === messageId || !isConversationOnServer(conversationId)) return
    reported.set(conversationId, messageId)
    void getConversationsClient()
      .then((conversationsClient) => conversationsClient.markRead(conversationId, messageId))
      .catch((error) => {
        if (reported.get(conversationId) === messageId) reported.delete(conversationId)
        console.warn('[keepReadMark] Failed to keep how far the chat was read:', error)
      })
  },
})
