import { chatIndexKey, chatMessagesKey, type PersistedChatState } from '@/features/chat/stores/chat-storage'
import type { ChatMessage, Conversation } from '@/features/chat/types'

const parseJson = (raw: string | null): unknown => (raw === null ? null : JSON.parse(raw))

/** What stands in storage, as written: `currentConversation` is still the id and nothing is filtered. */
export function readStoredChat(name: string): { version?: number; state: PersistedChatState } | null {
  const index = parseJson(localStorage.getItem(chatIndexKey(name))) as {
    version?: number
    state: PersistedChatState
  } | null
  if (!index) return null
  const conversations = index.state.conversations.map((entry): Conversation => {
    const messages = parseJson(localStorage.getItem(chatMessagesKey(name, entry.id)))
    return { ...entry, messages: Array.isArray(messages) ? (messages as ChatMessage[]) : [] }
  })
  return { version: index.version, state: { ...index.state, conversations } }
}
