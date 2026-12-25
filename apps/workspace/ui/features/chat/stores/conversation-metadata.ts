import type { StateCreator } from 'zustand'
import type { ChatMessage, ChatStore, Conversation } from '../types'
import type { SessionsSlice } from './sessions-store'
import { toast } from 'sonner'
import { getActiveLocale, getStoreTranslator } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { isConversationOnServer } from '../conversation-on-server'
import { getConversationsClient } from '../lib/conversations-client-access'
import { isRenamed, named, settledTitle } from '../lib/conversation-title'

const namedConversations = new Set<string>()

const messagePlainText = (message: ChatMessage): string => (message.content ?? '').trim()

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
    const { currentConversation, conversations } = get()
    const before = currentConversation?.id === conversationId ? currentConversation : conversations.find((c) => c.id === conversationId)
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
    const userMessages = conversation.messages.filter((m) => m.messageType === 'user')
    const firstQuestion = userMessages.length === 1 ? messagePlainText(userMessages[0]) : ''
    const firstAnswer = conversation.messages.find(
      (m) => m.messageType === 'agent_response' && messagePlainText(m).length > 0
    )
    if (hasRun || !firstQuestion || !firstAnswer || isRenamed(conversation, firstQuestion)) return settle()

    namedConversations.add(conversationId)
    const askedOver = conversation.title

    const payload = [
      { role: 'user' as const, content: firstQuestion },
      { role: 'assistant' as const, content: messagePlainText(firstAnswer) },
    ]

    getConversationsClient()
      .then((conversationsClient) =>
        conversationsClient.generateTitle(conversationId, payload, getActiveLocale())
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
