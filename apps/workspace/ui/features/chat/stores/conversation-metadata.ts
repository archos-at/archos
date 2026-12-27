import type { StateCreator } from 'zustand'
import type { ChatMessage, ChatStore, Conversation } from '../types'
import type { SessionsSlice } from './sessions-store'
import { toast } from 'sonner'
import type { ConversationTitleMessage } from '@/adapters/api/conversations-client'
import { getActiveLocale, getStoreTranslator } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { isConversationOnServer } from '../conversation-on-server'
import { conversationById } from '../lib/conversation-records'
import { getConversationsClient } from '../lib/conversations-client-access'
import { isRenamed, named, settledTitle } from '../lib/conversation-title'

const namedConversations = new Set<string>()

const NAMING_TYPES: ReadonlySet<string> = new Set(['user', 'prompt', 'agent_response'])
const MAX_OPENING_REPLIES = 8

const messagePlainText = (message: ChatMessage): string => (message.content ?? '').trim()

/** From the first question to the first answer, with what the agent asked back in between; null until it answered. */
const openingOf = (messages: readonly ChatMessage[]): ConversationTitleMessage[] | null => {
  const said = messages.filter((m) => NAMING_TYPES.has(m.messageType ?? '') && messagePlainText(m).length > 0)
  const from = said.findIndex((m) => m.messageType === 'user')
  const to = said.findIndex((m, index) => index > from && m.messageType === 'agent_response')
  if (from < 0 || to < 0) return null
  const [question, ...rest] = said.slice(from, to + 1)
  return [question, ...rest.slice(-MAX_OPENING_REPLIES)].map((m) => ({
    role: m.messageType === 'user' ? 'user' : 'assistant',
    content: messagePlainText(m),
  }))
}

export const createConversationMetadataSlice: StateCreator<
  ChatStore,
  [['zustand/devtools', never]],
  [],
  Pick<
    SessionsSlice,
    | 'updateConversationTitle'
    | 'maybeGenerateConversationName'
    | 'markConversationShared'
  >
> = (set, get) => {
  const changeConversation = (conversationId: string, change: (conversation: Conversation) => Conversation, action: string): void => {
    const { currentConversation, conversations } = get()
    const open = currentConversation?.id === conversationId ? change(currentConversation) : currentConversation
    const listed = conversations.map((c) => (c.id === conversationId ? change(c) : c))
    if (open === currentConversation && listed.every((c, i) => c === conversations[i])) return
    set({ conversations: listed, currentConversation: open }, false, action)
  }

  const syncTitle = (conversationId: string, title: string, before: Conversation): void => {
    void getConversationsClient()
      .then((conversationsClient) => conversationsClient.updateTitle(conversationId, title))
      .catch((err) => {
        console.warn('[updateConversationTitle] Failed to sync title to server:', err)
        if (!isConversationOnServer(conversationId)) return
        const restored = (conversation: Conversation): Conversation =>
          conversation.title === title ? { ...conversation, title: before.title, titleProvisional: before.titleProvisional } : conversation
        changeConversation(conversationId, restored, 'revertConversationTitle')
        toast.error(getStoreTranslator(chatCopy)('breadcrumb.renameFailed'))
      })
  }

  return {
  markConversationShared: (conversationId: string, shared: boolean) => {
    changeConversation(
      conversationId,
      (conversation) => ((conversation.shared === true) === shared ? conversation : { ...conversation, shared }),
      'markConversationShared'
    )
  },

  updateConversationTitle: (conversationId: string, title: string) => {
    const before = conversationById(get(), conversationId)
    if (!before) return
    changeConversation(conversationId, (conversation) => named(conversation, title), 'updateConversationTitle')
    syncTitle(conversationId, title, before)
  },

  maybeGenerateConversationName: (conversationId: string) => {
    if (namedConversations.has(conversationId)) return
    const settle = (): void => changeConversation(conversationId, settledTitle, 'settleProvisionalTitle')

    const { conversations } = get()
    const conversation = conversations.find((c) => c.id === conversationId)
    if (!conversation) return

    const hasRun = conversation.messages.some((m) => Boolean(m.runLedger || m.deepResearchJobId))
    const opening = openingOf(conversation.messages)
    if (hasRun || !opening || isRenamed(conversation, opening[0].content)) return settle()

    namedConversations.add(conversationId)
    const askedOver = conversation.title

    getConversationsClient()
      .then((conversationsClient) =>
        conversationsClient.generateTitle(conversationId, opening, getActiveLocale())
      )
      .then((result) => {
        const title = result.title.trim()
        if (!title) {
          namedConversations.delete(conversationId)
          settle()
          return
        }
        const stillAsked = (c: Conversation): boolean => c.title === askedOver
        if (!get().conversations.some((c) => c.id === conversationId && stillAsked(c))) return
        changeConversation(conversationId, (c) => (stillAsked(c) ? named(c, title) : c), 'nameConversation')
      })
      .catch((err) => {
        namedConversations.delete(conversationId)
        settle()
        console.warn('[maybeGenerateConversationName] Failed to generate name:', err)
      })
  },
  }
}
