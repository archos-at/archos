import { v4 as uuidv4 } from 'uuid'
import type { CardDecision, CardInteractions } from '@/features/cards/card-decision'
import type { AnswerExcerpt, ChatMessage, Conversation, ErrorCode } from '../types'
import { useLayoutStore } from '@/features/layout/store'
import { withErrorMessage } from './connection-errors'
import { errorConcernsTheThread, getErrorMeta } from '../lib/error-registry'
import { mergeRemoteMessages } from '../lib/remote-message-merge'
import { withUnseenAnswer } from '../lib/turn-selectors'
import { endsOnApproval } from '../lib/turn-row'
import {
  createNewConversation,
  updateConversationInList,
  withConversation,
} from '../lib/conversation-records'
import type { MessagesGet, MessagesSet, MessagesSlice } from './messages-slice-types'
import { titledByFirstMessage } from '../lib/conversation-title'
import { composerSubjectFor, subjectOnSide } from '../lib/composer-subject-side'
import { rememberedOnSide } from '../lib/project-scope'

const withoutOpenConversation = (projectId: string | null) => ({
  projectId,
  currentConversation: null,
  composerTemporary: false,
  isStreaming: false,
  isLoading: false,
  currentUserMessageId: null,
  pendingInteraction: null,
})

export const createConversationActions = (
  set: MessagesSet,
  get: MessagesGet
): Pick<
  MessagesSlice,
  | 'respondToPrompt'
  | 'addUserMessage'
  | 'adoptRunMessage'
  | 'patchConversationMessage'
  | 'setCardDecision'
  | 'addErrorCard'
  | 'dismissErrorCard'
  | 'dismissConnectionErrors'
  | 'setProjectId'
  | 'enterSide'
  | 'retryLastUserMessage'
  | 'sendOrPrefill'
  | 'insertRemoteMessages'
> => {
  return {
    respondToPrompt: (messageId: string, response: string) => {
      const { currentConversation, conversations } = get()
      if (!currentConversation) return

      const updatedMessages = currentConversation.messages.map((msg) =>
        msg.id === messageId
          ? { ...msg, promptResponse: response, isPromptResponded: true, promptRespondedAt: new Date().toISOString() }
          : msg
      )

      const updatedConversation: Conversation = {
        ...currentConversation,
        messages: updatedMessages,
        updatedAt: new Date(),
      }

      const updatedConversations = updateConversationInList(conversations, updatedConversation)

      set(
        {
          currentConversation: updatedConversation,
          conversations: updatedConversations,
          isLoading: true,
          pendingInteraction: null,
          ...(updatedMessages.some((msg) => msg.id === messageId && endsOnApproval(msg)) && { currentTurnStartedAt: Date.now() }),
        },
        false,
        'respondToPrompt'
      )

      void get()._persistPromptState(messageId, response)
    },

    addUserMessage: (
      content: string,
      metadata?: {
        enabledDataSources?: string[]
        messageFiles?: Array<{ id: string; fileName: string }>
        answerExcerpt?: AnswerExcerpt
        replacesMessageId?: string
      },
      conversationId?: string
    ) => {
      const { currentConversation, conversations, currentUserId } = get()
      const elsewhere =
        conversationId === undefined || conversationId === currentConversation?.id
          ? undefined
          : conversations.find((c) => c.id === conversationId)

      let conversation = elsewhere ?? currentConversation
      if (!conversation) {
        if (!currentUserId) {
          throw new Error('Cannot create conversation without authenticated user')
        }
        const layoutState = useLayoutStore.getState()
        conversation = {
          ...createNewConversation(currentUserId),
          projectId: get().projectId ?? null,
          enabledDataSourceIds: [...layoutState.enabledDataSourceIds],
        }
      }

      const newMessage: ChatMessage = {
        id: uuidv4(),
        role: 'user',
        content,
        timestamp: new Date(),
        messageType: 'user',
        enabledDataSources: metadata?.enabledDataSources,
        messageFiles: metadata?.messageFiles,
        ...(metadata?.answerExcerpt ? { answerExcerpt: metadata.answerExcerpt } : {}),
        ...(metadata?.replacesMessageId ? { replacesMessageId: metadata.replacesMessageId } : {}),
      }

      const updatedConversation: Conversation = {
        ...titledByFirstMessage(conversation, content),
        messages: [...conversation.messages, newMessage],
        updatedAt: new Date(),
      }

      const existingIndex = conversations.findIndex((c) => c.id === updatedConversation.id)
      let updatedConversations: Conversation[]

      if (existingIndex >= 0) {
        updatedConversations = updateConversationInList(conversations, updatedConversation)
      } else {
        updatedConversations = [updatedConversation, ...conversations]
      }

      set(
        {
          conversations: updatedConversations,
          ...(!elsewhere && {
            currentConversation: updatedConversation,
            isLoading: true,
            currentUserMessageId: newMessage.id,
            currentTurnStartedAt: Date.now(),
          }),
        },
        false,
        'addUserMessage'
      )

      void get()._appendMessage(newMessage, updatedConversation.id)
      return newMessage
    },

    adoptRunMessage: (conversationId: string, message: ChatMessage) => {
      const { currentConversation, conversations } = get()
      const target =
        conversations.find((c) => c.id === conversationId) ??
        (currentConversation?.id === conversationId ? currentConversation : undefined)
      if (!target) return
      const at = target.messages.findIndex((existing) => existing.id === message.id)
      if (at >= 0 && target.messages[at] === message) return
      const messages =
        at < 0
          ? [...target.messages, message]
          : target.messages.map((existing, index) => (index === at ? message : existing))

      const updatedConversation: Conversation = {
        ...target,
        messages,
        updatedAt: new Date(),
      }

      set(
        {
          ...(currentConversation?.id === conversationId && {
            currentConversation: updatedConversation,
          }),
          conversations: updateConversationInList(conversations, updatedConversation),
        },
        false,
        'adoptRunMessage'
      )
    },

    patchConversationMessage: (
      conversationId: string,
      messageId: string,
      patch: Partial<ChatMessage>
    ) => {
      const { currentConversation, conversations } = get()

      const targetConversation = conversations.find((c) => c.id === conversationId)
      if (!targetConversation) return

      const updatedMessages = targetConversation.messages.map((msg) =>
        msg.id === messageId ? { ...msg, ...patch } : msg
      )

      const updatedConversation: Conversation = {
        ...targetConversation,
        messages: updatedMessages,
        updatedAt: new Date(),
      }

      const updatedConversations = updateConversationInList(conversations, updatedConversation)

      const updatedCurrent =
        currentConversation?.id === conversationId ? updatedConversation : currentConversation

      set(
        {
          currentConversation: updatedCurrent,
          conversations: updatedConversations,
        },
        false,
        'patchConversationMessage'
      )
    },

    setCardDecision: (messageId: string, cardKey: string, decision: CardDecision) => {
      const { currentConversation, conversations } = get()

      const targetConversation = currentConversation?.messages.some((m) => m.id === messageId)
        ? currentConversation
        : conversations.find((c) => c.messages.some((m) => m.id === messageId))
      if (!targetConversation) return

      let cardInteractions: CardInteractions | undefined
      const updatedMessages = targetConversation.messages.map((msg) => {
        if (msg.id !== messageId) return msg
        cardInteractions = {
          ...msg.cardInteractions,
          [cardKey]: { decision, decidedAt: new Date().toISOString() },
        }
        return { ...msg, cardInteractions }
      })
      if (!cardInteractions) return

      const updatedConversation: Conversation = {
        ...targetConversation,
        messages: updatedMessages,
      }

      set(
        {
          conversations: updateConversationInList(conversations, updatedConversation),
          ...(currentConversation?.id === targetConversation.id && {
            currentConversation: updatedConversation,
          }),
        },
        false,
        'setCardDecision'
      )

      void get()._persistCardInteractions(targetConversation.id, messageId, cardInteractions)
    },

    addErrorCard: (code: ErrorCode, message?: string, details?: string, conversationId?: string) => {
      const { currentConversation, conversations } = get()
      const owner =
        conversationId === undefined || conversationId === currentConversation?.id
          ? currentConversation
          : conversations.find((conversation) => conversation.id === conversationId)
      if (!owner) return

      const errorMeta = getErrorMeta(code)

      const errorMessage: ChatMessage = {
        id: uuidv4(),
        role: 'assistant',
        content: message || errorMeta.defaultMessage,
        timestamp: new Date(),
        messageType: 'error',
        errorData: {
          errorCode: code,
          errorMessage: message,
          errorDetails: details,
        },
      }

      set(
        {
          ...withConversation(get(), {
            ...owner,
            messages: withErrorMessage(owner.messages, errorMessage),
            updatedAt: new Date(),
          }),
          unseenAnswers: withUnseenAnswer(get(), owner.id, 'failed'),
        },
        false,
        'addErrorCard'
      )

      if (errorConcernsTheThread(code)) {
        void get()._appendMessage(errorMessage, owner.id)
      }
    },

    dismissErrorCard: (messageId: string) => {
      const { currentConversation, conversations } = get()
      if (!currentConversation) return

      const updatedMessages = currentConversation.messages.filter((msg) => msg.id !== messageId)

      const updatedConversation: Conversation = {
        ...currentConversation,
        messages: updatedMessages,
        updatedAt: new Date(),
      }

      const updatedConversations = updateConversationInList(conversations, updatedConversation)

      set(
        {
          currentConversation: updatedConversation,
          conversations: updatedConversations,
        },
        false,
        'dismissErrorCard'
      )
    },

    dismissConnectionErrors: (conversationId?: string) => {
      const { currentConversation, conversations } = get()
      const owner =
        conversationId === undefined || conversationId === currentConversation?.id
          ? currentConversation
          : conversations.find((conversation) => conversation.id === conversationId)
      if (!owner) return

      const updatedMessages = owner.messages.filter(
        (msg) =>
          !(msg.messageType === 'error' && msg.errorData?.errorCode?.startsWith('connection.'))
      )

      if (updatedMessages.length === owner.messages.length) return

      set(
        withConversation(get(), { ...owner, messages: updatedMessages, updatedAt: new Date() }),
        false,
        'dismissConnectionErrors'
      )
    },

    setProjectId: (projectId: string | null) => {
      const { currentConversation } = get()

      if (
        projectId &&
        currentConversation?.projectId &&
        currentConversation.projectId !== projectId
      ) {
        set(withoutOpenConversation(projectId), false, 'setProjectId:clearCrossProjectConversation')
        return
      }

      set({ projectId }, false, 'setProjectId')
    },

    enterSide: (projectId: string | null, linkedId: string | null = null) => {
      if (composerSubjectFor(get(), projectId) !== get().composerSubject) {
        set(subjectOnSide(null, undefined), false, 'enterSide:dropOtherSideSubject')
      }
      const { currentConversation: open, conversations, currentUserId } = get()
      const onSide = (c: Conversation): boolean => (projectId === null ? !c.projectId : c.projectId === projectId)
      if (open && onSide(open)) {
        set({ projectId }, false, 'enterSide')
        return
      }
      if (open) set(withoutOpenConversation(projectId), false, 'enterSide:leaveOtherSide')
      else set({ projectId }, false, 'enterSide')
      const reopen = linkedId ?? rememberedOnSide(get(), projectId)
      const last = conversations.find((c) => c.id === reopen && onSide(c) && c.userId === currentUserId)
      if (last) get().selectConversation(last.id)
    },

    sendOrPrefill: (text) => {
      const { chatSendFn, setComposerPrefill } = get()
      if (chatSendFn) chatSendFn(text)
      else setComposerPrefill(text)
    },

    retryLastUserMessage: () => {
      const { currentConversation, chatSendFn, currentUserId, setComposerPrefill } = get()
      const messages = currentConversation?.messages
      if (!messages || messages.length === 0) return
      const lastUser = [...messages]
        .reverse()
        .find((msg) => msg.messageType === 'user' || msg.role === 'user')
      const text = lastUser?.content?.trim()
      if (!text) return
      const after = lastUser ? messages.indexOf(lastUser) : -1
      const failed = messages.filter((msg, index) => index > after && msg.failed)
      if (currentConversation && failed.length > 0) {
        set(
          withConversation(get(), { ...currentConversation, messages: messages.filter((msg) => !failed.includes(msg)) }),
          false,
          'retryLastUserMessage'
        )
      }
      if (chatSendFn) {
        const askedByMe = !lastUser?.authorUserId || lastUser.authorUserId === currentUserId
        chatSendFn(text, {
          ...(lastUser?.answerExcerpt ? { answerExcerpt: lastUser.answerExcerpt } : {}),
          ...(lastUser && askedByMe ? { replacesMessageId: lastUser.id } : {}),
        })
      } else {
        setComposerPrefill(text)
      }
    },

    insertRemoteMessages: (
      conversationId: string,
      messages: ChatMessage[],
      options?: { replace?: boolean }
    ) => {
      const { conversations, currentConversation } = get()

      const target =
        conversations.find((c) => c.id === conversationId) ??
        (currentConversation?.id === conversationId ? currentConversation : undefined)
      if (!target) return

      const { messages: merged, added } = mergeRemoteMessages(
        target.messages,
        messages,
        options?.replace ?? false
      )
      if (merged === target.messages) return

      const updatedConversation: Conversation = {
        ...target,
        messages: merged,
        ...(added ? { updatedAt: new Date() } : {}),
      }

      set(
        {
          conversations: updateConversationInList(conversations, updatedConversation),
          ...(currentConversation?.id === conversationId && {
            currentConversation: updatedConversation,
          }),
        },
        false,
        'insertRemoteMessages'
      )

    },
  }
}
