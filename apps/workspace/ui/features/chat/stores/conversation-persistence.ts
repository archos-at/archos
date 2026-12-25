import type { StateCreator } from 'zustand'
import type { ChatMessage, ChatStore, Conversation } from '../types'
import type { SessionsSlice } from './sessions-store'
import type { CardInteractions } from '@/features/cards/card-decision'
import type { MessageStages } from '@/lib/conversations/message-stages'
import { ANSWER_PROVENANCE_FIELDS } from '@/lib/conversations/message-provenance'
import { encodeCitations } from '../lib/citations'
import { turnRowIndex } from '../lib/turn-row'
import { isConfirmedOnServer, markConversationOnServer } from '../conversation-on-server'
import { addUnsaved, forgetUnsaved, type ChatWrite, type NewChat } from '../lib/unsaved-chats'
import { pageOwner } from '@/shared/session/page-owner'
import { recordCreateFailed, recordCreateStarted, recordCreatedTemporary } from '../lib/temporary-created'
import { getConversationsClient } from '../lib/conversations-client-access'

const ensuredServerConversations = new Map<string, Promise<void>>()

const ensureServerConversation = (conversationId: string, chat: NewChat): Promise<void> => {
  const inFlight = ensuredServerConversations.get(conversationId)
  if (inFlight) return inFlight

  const promise = (async () => {
    const conversationsClient = await getConversationsClient()
    recordCreateStarted(conversationId, chat.temporary === true)
    const created = await conversationsClient.create(
      conversationId,
      chat.title,
      chat.projectId,
      chat.subjectDocumentId ? { resourceType: 'document', resourceId: chat.subjectDocumentId } : null,
      chat.temporary
    )
    recordCreatedTemporary(conversationId, created?.temporary === true)
    markConversationOnServer(conversationId)
  })()

  const tracked = promise.catch((err) => {
    ensuredServerConversations.delete(conversationId)
    recordCreateFailed(conversationId)
    throw err
  })
  ensuredServerConversations.set(conversationId, tracked)
  return tracked
}

const newChatOf = (conversation: Conversation): NewChat => ({
  title: conversation.title || undefined,
  projectId: conversation.projectId ?? null,
  subjectDocumentId: conversation.subjectResourceId ?? null,
  temporary: conversation.temporary,
})

const conversationOf = (
  { currentConversation, conversations }: Pick<ChatStore, 'currentConversation' | 'conversations'>,
  conversationId?: string
): Conversation | null => {
  if (conversationId === undefined || conversationId === currentConversation?.id) return currentConversation
  return conversations.find((conversation) => conversation.id === conversationId) ?? null
}

export const forgetServerConversation = (conversationId: string): void => {
  ensuredServerConversations.delete(conversationId)
  forgetUnsaved(conversationId)
}

export const createConversationPersistenceSlice: StateCreator<
  ChatStore,
  [['zustand/devtools', never]],
  [],
  Pick<
    SessionsSlice,
    | '_ensureConversationExists'
    | '_createUnsavedChat'
    | '_appendMessage'
    | '_persistPromptState'
    | '_persistStageOutput'
    | '_persistTurnProvenance'
    | '_cutStoppedAnswer'
    | '_persistCardInteractions'
  >
> = (_set, get) => {
  const save = (conversation: Conversation, write: ChatWrite): Promise<void> =>
    addUnsaved(conversation.id, newChatOf(conversation), write, {
      owner: pageOwner(),
      confirmed: isConfirmedOnServer(conversation.id),
    })

  return {
  _createUnsavedChat: ensureServerConversation,

  _ensureConversationExists: async () => {
    const { currentConversation } = get()
    if (!currentConversation) return

    try {
      await ensureServerConversation(currentConversation.id, newChatOf(currentConversation))
    } catch (err) {
      console.warn('[ensureConversationExists] Failed:', err)
    }
  },

  _appendMessage: async (message: ChatMessage, conversationId?: string) => {
    const currentConversation = conversationOf(get(), conversationId)
    if (!currentConversation) return

    await save(currentConversation, {
      kind: 'message',
      message: {
        id: message.id,
        role: message.role,
        content: message.content,
        messageType: message.messageType,
        metadata: {
          ...(message.errorData && { errorData: message.errorData }),
          ...(message.fileData && { fileData: message.fileData }),
          ...(message.cards && { cards: message.cards }),
          ...(message.answerMeta && { answerMeta: message.answerMeta }),
          ...(message.stopped && {
            provenance: { stopped: true, ...(message.interrupted && { interrupted: true }) },
          }),
          ...(message.cardInteractions && { cardInteractions: message.cardInteractions }),
          ...(message.enabledDataSources && { enabledDataSources: message.enabledDataSources }),
          ...(message.messageFiles && { messageFiles: message.messageFiles }),
          ...(message.answerExcerpt && { answerExcerpt: message.answerExcerpt }),
          ...(message.replacesMessageId && { replacesMessageId: message.replacesMessageId }),
          ...(message.messageType === 'prompt'
            ? {
                prompt: {
                  ...(message.promptId && { promptId: message.promptId }),
                  ...(message.promptParentId && { promptParentId: message.promptParentId }),
                  ...(message.promptInputType && { promptInputType: message.promptInputType }),
                  ...(message.promptOptions && { promptOptions: message.promptOptions }),
                  ...(message.promptQuestions && { promptQuestions: message.promptQuestions }),
                  ...(message.promptPlaceholder && {
                    promptPlaceholder: message.promptPlaceholder,
                  }),
                  ...(message.promptProposalId && { promptProposalId: message.promptProposalId }),
                  ...(get().currentUserId ? { promptFor: get().currentUserId } : {}),
                },
              }
            : {}),
          ...(() => {
            const citations = encodeCitations(message.citations)
            return citations ? { citations } : {}
          })(),
          ...(() => {
            const readSources = encodeCitations(message.readSources)
            return readSources ? { readSources } : {}
          })(),
        },
        createdAt:
          message.timestamp instanceof Date
            ? message.timestamp.toISOString()
            : String(message.timestamp),
      },
    })
  },

  _persistPromptState: async (messageId: string, response: string) => {
    const { currentConversation } = get()
    if (!currentConversation) return
    try {
      const conversationsClient = await getConversationsClient()
      await conversationsClient.updateMessagePromptState(currentConversation.id, messageId, {
        response,
      })
    } catch (err) {
      console.warn('[persistPromptState] Failed:', err)
    }
  },

  _persistStageOutput: async (conversationId: string, messageId: string, stages: MessageStages) => {
    const conversation = conversationOf(get(), conversationId)
    if (conversation) await save(conversation, { kind: 'stages', messageId, stages: { ...stages } })
  },

  _persistTurnProvenance: async (after?: Promise<unknown>, turn?: { conversationId: string; turnId: string }) => {
    const currentConversation = conversationOf(get(), turn?.conversationId)
    const currentUserMessageId = turn?.turnId ?? get().currentUserMessageId
    if (!currentConversation) return

    const messages = currentConversation.messages
    const turnRow = currentUserMessageId
      ? messages[turnRowIndex(messages, { conversationId: currentConversation.id, turnId: currentUserMessageId })]
      : undefined
    const assistantMessage = [...messages].reverse().find((message) => message.role === 'assistant')

    const targets: Array<[string, Record<string, unknown>]> = []

    if (turnRow?.thinkingSteps?.length) {
      targets.push([turnRow.id, { thinkingSteps: turnRow.thinkingSteps }])
    }

    if (assistantMessage) {
      const provenance = Object.fromEntries(
        ANSWER_PROVENANCE_FIELDS.map((field) => [field, assistantMessage[field]] as const).filter(([, value]) =>
          Array.isArray(value) ? value.length > 0 : Boolean(value)
        )
      )

      if (Object.keys(provenance).length > 0) targets.push([assistantMessage.id, provenance])
    }

    if (targets.length === 0) return

    await after?.catch(() => undefined)
    for (const [messageId, provenance] of targets) {
      await save(currentConversation, { kind: 'provenance', messageId, provenance })
    }
  },

  _cutStoppedAnswer: async (conversationId: string, messageId: string, turnId: string, shown: string) => {
    const conversation = conversationOf(get(), conversationId)
    if (conversation) await save(conversation, { kind: 'stopped', messageId, turnId, shown })
  },

  _persistCardInteractions: async (
    conversationId: string,
    messageId: string,
    cardInteractions: CardInteractions
  ) => {
    try {
      const conversationsClient = await getConversationsClient()
      await conversationsClient.updateMessageCardInteractions(
        conversationId,
        messageId,
        cardInteractions
      )
    } catch (err) {
      console.warn('[persistCardInteractions] Failed:', err)
    }
  },
}
}
