import type { StateCreator } from 'zustand'
import type { ChatMessage, ChatStore, Conversation } from '../types'
import { useLayoutStore } from '@/features/layout/store'
import { useDocumentsStore } from '@/features/documents/store'
import { discardSessionDocumentsResources } from '@/features/documents/discard-session-resources'
import { isAwaitingServerMessages } from './chat-storage'
import { hasLiveRun, hasNoUserChatMessages } from '../lib/session-activity'
import { conversationMatchesProject, conversationsOnSide, isHiddenJobConversation } from '../lib/project-scope'
import { questionOfTurn, replyTurnId } from '@/lib/turns/reply-turn'
import { turnStateFor } from './messages-store'
import { questionIdOfTurn, runningTurnIn, withoutUnseenAnswer } from '../lib/turn-selectors'
import { createNewConversation } from './new-conversation'
import { subjectOnSide } from '../lib/composer-subject-side'
import { hydratingConversationIds, sideLoadsChangeHands } from './session-server-sync'
import type { SessionsSlice } from './sessions-store'

const MEANINGFUL = new Set(['user', 'assistant', 'agent_response', 'error', 'prompt'])
const ANSWERS = new Set(['assistant', 'agent_response', 'error'])

const answeredSince = (conversation: Conversation, resumable: SessionsSlice['resumableTurn']): boolean => {
  if (resumable?.conversationId !== conversation.id) return false
  const asked = conversation.messages.findIndex((m) => m.id === resumable.turnId)
  return asked === -1 || conversation.messages.slice(asked + 1).some((m) => ANSWERS.has(m.messageType ?? ''))
}

const isAskedOf = ({ promptFor }: ChatMessage, userId: string | null): boolean => !promptFor || promptFor === userId

const turnOfPrompt = (conversationId: string, prompt: ChatMessage, userId: string | null): string | undefined =>
  prompt.promptParentId ??
  (prompt.isPromptResponded && prompt.promptId && isAskedOf(prompt, userId)
    ? replyTurnId(conversationId, { turnId: prompt.id, interactionId: prompt.promptId })
    : undefined)

const unansweredTurnIn = ({ id, messages }: Conversation, userId: string | null): string | undefined => {
  const last = messages.findLast((m) => MEANINGFUL.has(m.messageType ?? ''))
  if (last?.unsent) return undefined
  const turnId = last?.messageType === 'user' ? last.id : last?.messageType === 'prompt' ? turnOfPrompt(id, last, userId) : undefined
  const asker = turnId && questionOfTurn(messages, id, turnId)?.authorUserId
  return asker && asker !== userId ? undefined : turnId
}

const getDefaultEnabledDataSourceIds = (): string[] => {
  const layoutStore = useLayoutStore.getState()
  return layoutStore.availableDataSources?.map((source) => source.id) ?? []
}

export const resetDraftDataSources = (): void =>
  useLayoutStore.getState().setEnabledDataSources(getDefaultEnabledDataSourceIds())

const restoreConversationDataSources = (conversation: Conversation): void => {
  const layoutStore = useLayoutStore.getState()

  if (conversation.enabledDataSourceIds) {
    const availableIds = new Set(layoutStore.availableDataSources?.map((source) => source.id) ?? [])
    const validIds = conversation.enabledDataSourceIds.filter((id) => availableIds.has(id))
    layoutStore.setEnabledDataSources(validIds)
    return
  }

  const defaultIds = getDefaultEnabledDataSourceIds()
  layoutStore.setEnabledDataSources(defaultIds)
}

const maybeDiscardAbandonedUploadOnlySession = (
  get: () => ChatStore,
  sessionId: string | null | undefined
): void => {
  if (!sessionId) return

  const { conversations, currentUserId, pendingInteraction, currentConversation } = get()
  if (pendingInteraction && currentConversation?.id === sessionId) return

  const conv = conversations.find((c) => c.id === sessionId && c.userId === currentUserId)
  if (!conv) return
  if (isAwaitingServerMessages(conv.id) || hydratingConversationIds.has(conv.id)) return
  if (!hasNoUserChatMessages(conv.messages)) return
  if (hasLiveRun(conv.messages)) return
  if (get().composerDrafts[conv.id]?.trim()) return

  const docsInFlight = useDocumentsStore
    .getState()
    .trackedFiles.some(
      (f) =>
        f.collectionName === sessionId && (f.status === 'uploading' || f.status === 'ingesting')
    )
  if (docsInFlight) return

  discardSessionDocumentsResources(sessionId)
  get()
    .deleteConversation(sessionId)
    .catch((err: unknown) => {
      console.warn('[sessions] discarding an empty chat failed; it stays listed:', sessionId, err)
    })
}

export const createSessionNavigationSlice: StateCreator<
  ChatStore,
  [['zustand/devtools', never]],
  [],
  Pick<
    SessionsSlice,
    | 'setPendingMessagesFor'
    | 'setCurrentUser'
    | 'getUserConversations'
    | 'createConversation'
    | 'startNewSessionDraft'
    | 'ensureSession'
    | 'selectConversation'
    | 'restoreSessionState'
    | 'hasAnyBusySession'
  >
> = (set, get) => ({
  setPendingMessagesFor: (conversationId: string | null) => {
    if (get().pendingMessagesFor === conversationId) return
    set({ pendingMessagesFor: conversationId }, false, 'setPendingMessagesFor')
  },

  setCurrentUser: (userId: string | null) => {
    const { conversations, currentConversation, projectId } = get()
    if (sideLoadsChangeHands(userId)) set({ serverSides: {}, linkAsks: {}, serverConversationsLoaded: false }, false, 'forgetServerSides')

    const shouldClearCurrent =
      currentConversation && (userId === null || currentConversation.userId !== userId)

    const userConversations = userId
      ? conversations.filter(
          (c) =>
            c.userId === userId &&
            conversationMatchesProject(c, projectId) &&
            !isHiddenJobConversation(c)
        )
      : []
    const newCurrentConversation = shouldClearCurrent
      ? (userConversations.find((c) => !c.startedByAgent) ?? null)
      : currentConversation

    set(
      {
        currentUserId: userId,
        currentConversation: newCurrentConversation,
      },
      false,
      'setCurrentUser'
    )

    if (newCurrentConversation) {
      get().restoreSessionState(newCurrentConversation)
      restoreConversationDataSources(newCurrentConversation)
    } else {
      set(
        {
          pendingInteraction: null,
        },
        false,
        'setCurrentUser:clearState'
      )
    }
  },

  getUserConversations: () => {
    const { conversations, currentUserId, projectId } = get()
    return conversationsOnSide(conversations, currentUserId, projectId)
  },

  createConversation: () => {
    const { currentUserId, projectId } = get()
    if (!currentUserId) {
      throw new Error('Cannot create conversation without authenticated user')
    }
    const layoutState = useLayoutStore.getState()
    const defaultEnabledDataSourceIds = getDefaultEnabledDataSourceIds()
    layoutState.setEnabledDataSources(defaultEnabledDataSourceIds)
    const newConversation: Conversation = {
      ...createNewConversation(currentUserId, projectId ?? null, get().composerSubject, get().composerTemporary),
      enabledDataSourceIds: defaultEnabledDataSourceIds,
    }
    set(
      (state) => ({
        conversations: [newConversation, ...state.conversations],
        currentConversation: newConversation,
        composerTemporary: false,
        pendingInteraction: null,
      }),
      false,
      'createConversation'
    )
    return newConversation
  },

  startNewSessionDraft: () => {
    const { currentUserId, currentConversation } = get()
    if (!currentUserId) {
      throw new Error('Cannot start session draft without authenticated user')
    }

    maybeDiscardAbandonedUploadOnlySession(get, currentConversation?.id)

    resetDraftDataSources()

    set(
      {
        currentConversation: null,
        ...subjectOnSide(null, undefined),
        composerTemporary: false,
        isStreaming: false,
        isLoading: false,
        currentUserMessageId: null,
        pendingInteraction: null,
        pendingMessagesFor: null,
        draftsStarted: get().draftsStarted + 1,
      },
      false,
      'startNewSessionDraft'
    )
  },

  ensureSession: () => {
    const { currentConversation, currentUserId, projectId } = get()

    if (currentConversation?.id) {
      return currentConversation.id
    }
    if (!currentUserId) {
      return undefined
    }

    const newConversation: Conversation = {
      ...createNewConversation(currentUserId, projectId ?? null, get().composerSubject, get().composerTemporary),
      enabledDataSourceIds: [...useLayoutStore.getState().enabledDataSourceIds],
    }
    set(
      (state) => ({
        conversations: [newConversation, ...state.conversations],
        currentConversation: newConversation,
        composerTemporary: false,
        pendingInteraction: null,
      }),
      false,
      'ensureSession'
    )
    return newConversation.id
  },

  selectConversation: (conversationId: string) => {
    const beforeLeave = get()
    const leavingId =
      beforeLeave.currentConversation?.id && beforeLeave.currentConversation.id !== conversationId
        ? beforeLeave.currentConversation.id
        : undefined

    const canOpen = (candidate: Conversation | undefined): candidate is Conversation =>
      candidate !== undefined &&
      candidate.userId === get().currentUserId &&
      conversationMatchesProject(candidate, get().projectId)

    if (leavingId) maybeDiscardAbandonedUploadOnlySession(get, leavingId)

    const conversation = get().conversations.find((c) => c.id === conversationId)
    if (canOpen(conversation)) {
      set(
        {
          currentConversation: conversation,
          unseenAnswers: withoutUnseenAnswer(get().unseenAnswers, conversation.id),
          pendingMessagesFor: null,
          composerTemporary: false,
          ...subjectOnSide(
            conversation.subjectResourceId
              ? { resourceType: 'document' as const, resourceId: conversation.subjectResourceId, title: null }
              : null,
            conversation.projectId ?? null
          ),
        },
        false,
        'selectConversation'
      )

      get().restoreSessionState(conversation)
      restoreConversationDataSources(conversation)
      void get().hydrateConversationMessages(conversation.id)
    }
  },

  restoreSessionState: (conversation: Conversation) => {
    const turnState = turnStateFor(get().turns, conversation.id)
    const running = runningTurnIn(get().turns, conversation.id)
    const questionId = running && questionIdOfTurn(conversation, running.turnId)
    const resumed = questionId && questionId !== get().currentUserMessageId
    set(
      { ...turnState, ...(resumed && { currentUserMessageId: questionId, currentTurnStartedAt: null }) },
      false,
      'restoreSessionState'
    )
    if (turnState.isStreaming || turnState.pendingInteraction) return

    const turnId = unansweredTurnIn(conversation, get().currentUserId)
    if (turnId) set({ resumableTurn: { conversationId: conversation.id, turnId } }, false, 'restoreSessionState:resumable')
    else if (answeredSince(conversation, get().resumableTurn)) set({ resumableTurn: null }, false, 'restoreSessionState:answered')
  },

  hasAnyBusySession: () => Object.values(get().turns).some((view) => view.phase === 'running'),
})
