'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { v4 as uuidv4 } from 'uuid'
import { useShallow } from 'zustand/react/shallow'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { connectorChatCopy } from '@/i18n/namespaces/connector-chat'
import { useAuth } from '@/adapters/auth'
import { checkBackendHealthCached } from '@/shared/hooks/use-backend-health'
import { useThreadSharing } from '@/shared/collaboration/thread-sharing'
import type { AddresseeSet } from '@/lib/mentions/types'
import { useChatStore } from '../store'
import { isTransientConnectionError } from '@/features/layout/lib/thread-phase'
import { registerStopStreamingHandler, runningTurnIn } from '../stores/messages-store'
import type { RespondToInteraction } from '../stores/interaction-store'
import { answerTo, openQuestionIn, replyTurnId } from '../lib/turn-selectors'
import { useConnectionRecovery } from './use-connection-recovery'
import { useEffortStore } from '../stores/effort-store'
import { capturePosthog } from '@/lib/analytics/posthog'
import type { ChatEffort } from '@/lib/reasoning-settings/catalog'
import { getPosthogSessionId } from '@/lib/analytics/posthog'
import { afterTemporarySettled } from '../lib/temporary-conversation'
import { afterConnectorChoicesSaved } from '../lib/connector-choices'
import {
  focusElementOf,
  focusPassageOf,
  focusRegionOf,
  openCanvasFocus,
  registerCanvasChatSender,
  registerCanvasChatSteerer,
  type CanvasChatSteer,
  type CanvasFocus,
} from '../lib/canvas-bridge'
import { askedFromNotes } from '../asked-from-notes'
import { askContextOf, chatInStore, isOpenChat, sendMetadataOf } from '../lib/ask-context'
import { takeAskFrame } from '../ask-frame'
import { keepAskedArea } from '../asked-area'
import type { DocumentVersionState } from '@/lib/documents/lifecycle-types'
import type { AnswerExcerpt, ChatMessage, Conversation, PendingInteraction } from '../types'
import { focusShelfOf } from '../composer-types'
import { NO_NOTE_OFFERS, createTurnDriver, notAskedYet, type ConnectionFailure, type DriverHooks, type NoteOffers, type TurnDriver, type UserMessage } from '../lib/turn-driver'
import { createDriverPool, type DriverPool } from '../lib/turn-driver-pool'
import type { TurnView } from '@/lib/turns/turn-fold'
import {
  readAddresseeRuling,
  readSendFailure,
  type SendMessageFailure,
  type SendMessageOptions,
  type SendMessageOutcome,
} from '../lib/send-message-result'
import { discoverBudgetFailureMessage } from '../lib/budget-failure-message'
import { offerSubagentControls } from '../lib/subagent-controls'
import { ownsRunningTurnIn, ownsUnansweredTurnIn } from '../lib/turn-ownership'
import { viewerClientTools } from '../lib/viewer-actions'
import { answerReadIn } from '@/shared/answer-read-in'
import { askedOnComputer } from '@/shared/asked-on-computer'
import { ownProjectOf } from '../lib/own-project'
import { titledByFirstMessage } from '../lib/conversation-title'

export type { SendMessageOutcome } from '../lib/send-message-result'
export { ACK_TIMEOUT_MS, DELTA_FLUSH_MS, type SteerOptions, type TurnDriver } from '../lib/turn-driver'

type LocalConversations = {
  getState: () => { currentConversation: Conversation | null; conversations: Conversation[] }
  setState?: (partial: Partial<{ currentConversation: Conversation | null; conversations: Conversation[] }>) => void
}

function replaceLocalConversation(store: LocalConversations, id: string, change: (conversation: Conversation) => Conversation): void {
  const { currentConversation, conversations } = store.getState()
  if (typeof store.setState !== 'function') return
  store.setState({
    ...(currentConversation?.id === id ? { currentConversation: change(currentConversation) } : {}),
    conversations: conversations.map((conversation) => (conversation.id === id ? change(conversation) : conversation)),
  })
}

function appendLocalUserMessage(message: ChatMessage): { settle: (patch: Partial<ChatMessage>) => void; withdraw: () => void } | null {
  const store = useChatStore as unknown as LocalConversations
  const before = store.getState().currentConversation
  if (!before || typeof store.setState !== 'function') return null
  const appended = { ...titledByFirstMessage(before, message.content), messages: [...before.messages, { ...message, unsent: true as const }], updatedAt: new Date() }
  const titledHere = appended.title !== before.title || appended.titleProvisional !== before.titleProvisional
  replaceLocalConversation(store, before.id, (conversation) => ({
    ...conversation,
    ...(titledHere && { title: appended.title, titleProvisional: appended.titleProvisional }),
    messages: [...conversation.messages, ...appended.messages.slice(-1)],
    updatedAt: appended.updatedAt,
  }))
  return {
    settle: (patch) =>
      replaceLocalConversation(store, before.id, (conversation) => ({
        ...conversation,
        messages: conversation.messages.map((m) => {
          if (m.id !== message.id) return m
          const { unsent: _accepted, ...sent } = m
          return { ...sent, ...patch }
        }),
      })),
    withdraw: () =>
      replaceLocalConversation(store, before.id, (conversation) => {
        const messages = conversation.messages.filter((m) => m.id !== message.id)
        const ownTitle = titledHere && !conversation.contentLocked && conversation.titleProvisional === true && conversation.title === appended.title
        const nextUser = messages.find((m) => m.messageType === 'user')
        const retitled = !ownTitle
          ? conversation
          : nextUser
            ? titledByFirstMessage({ ...conversation, messages: [] }, nextUser.content)
            : { ...conversation, title: before.title, titleProvisional: before.titleProvisional }
        return {
          ...retitled,
          messages,
          updatedAt: conversation.updatedAt === appended.updatedAt ? before.updatedAt : conversation.updatedAt,
        }
      }),
  }
}

const openVersionState = (state: DocumentVersionState | null | undefined): UserMessage['focus_version_state'] =>
  state === 'draft' || state === 'in_review' || state === 'changes_requested' ? state : null

interface UseWebSocketChatOptions {
  autoConnect?: boolean
  canCollaborate?: boolean
}

interface UseWebSocketChatReturn {
  sendMessage: (content: string, options?: SendMessageOptions) => boolean | Promise<SendMessageOutcome>
  respondToInteraction: RespondToInteraction
  noteSendIntent: () => void
  isLoading: boolean
  pendingInteraction: PendingInteraction | null
  steer: (request: CanvasChatSteer) => boolean
  canSteer: boolean
  /** Asks for a note back that the running answer has not read; absent where the server cannot give it back. */
  withdrawNote?: (steerId: string) => void
}

export const useWebSocketChat = (options: UseWebSocketChatOptions = {}): UseWebSocketChatReturn => {
  const { autoConnect = true, canCollaborate = false } = options
  const { user, authRequired, isLoading: authLoading, getAccessToken } = useAuth()
  const tChat = useTranslations(chatCopy)
  const tConnectors = useTranslations(connectorChatCopy)

  const { currentConversationId, ownsUnansweredTurn, isLoading, pendingInteraction, resumableTurn } =
    useChatStore(
      useShallow((s) => ({
        currentConversationId: s.currentConversation?.id,
        ownsUnansweredTurn: ownsUnansweredTurnIn(s.currentConversation?.messages, s.currentUserId),
        isLoading: s.isLoading,
        pendingInteraction: s.pendingInteraction,
        resumableTurn: s.resumableTurn,
      }))
    )
  const ownsRunningTurn = useChatStore(ownsRunningTurnIn)
  const projectId = useChatStore((s) => s.projectId) || undefined
  const addUserMessage = useChatStore((s) => s.addUserMessage)
  const addErrorCard = useChatStore((s) => s.addErrorCard)
  const respondToPrompt = useChatStore((s) => s.respondToPrompt)
  const setCurrentUser = useChatStore((s) => s.setCurrentUser)

  useEffect(() => {
    setCurrentUser(user?.id ?? null)
  }, [user?.id, setCurrentUser])

  const threadSharing = useThreadSharing(currentConversationId)

  const socketGateRef = useRef<{
    conversationId: string | undefined
    intent: boolean
    open: boolean
  }>({ conversationId: undefined, intent: false, open: false })

  const [, bumpSocketGate] = useState(0)

  if (socketGateRef.current.conversationId !== currentConversationId) {
    socketGateRef.current = { conversationId: currentConversationId, intent: false, open: false }
  }

  const noteSendIntent = useCallback(() => {
    if (socketGateRef.current.intent) return
    socketGateRef.current.intent = true
    bumpSocketGate((n) => n + 1)
  }, [])

  if (
    !canCollaborate ||
    threadSharing === 'private' ||
    socketGateRef.current.intent ||
    ownsUnansweredTurn
  ) {
    socketGateRef.current.open = true
  }
  const socketPermitted = socketGateRef.current.open

  const [isConnected, setIsConnected] = useState(false)
  const [noteOffers, setNoteOffers] = useState(NO_NOTE_OFFERS)

  const askNextRef = useRef<(conversationId: string, text: string) => void>(() => undefined)
  const isSessionExpired = authRequired && !user && !authLoading
  const hooks = {
    refreshAuth: async () => {
      if (!authRequired || !getAccessToken) return
      await getAccessToken()
    },
    onGaveUp: (conversationId: string) => explainConnectionFailure(conversationId),
    onOffline: (conversationId: string) => {
      if (!isOpenChat(conversationId)) return
      if (useChatStore.getState().currentConversation?.messages.some(isTransientConnectionError)) return
      addErrorCard('connection.lost')
    },
    askNext: (conversationId: string, text: string) => askNextRef.current(conversationId, text),
    onConnectorsNotSaved: (conversationId: string, turnId: string) => {
      useChatStore.getState().failTurn(turnId)
      addErrorCard('system.unknown', tConnectors('menu.turnHeld'), undefined, conversationId)
    },
  }
  const hooksRef = useRef(hooks)
  useEffect(() => {
    hooksRef.current = hooks
  })

  const budgetCheckedRef = useRef(new Set<string>())
  const explainConnectionFailure = async (conversationId: string): Promise<ConnectionFailure> => {
    if (!isOpenChat(conversationId)) return 'unwatched'
    if (!budgetCheckedRef.current.has(conversationId)) {
      budgetCheckedRef.current.add(conversationId)
      const budgetMessage = await discoverBudgetFailureMessage(tChat)
      if (!isOpenChat(conversationId)) return 'unwatched'
      if (budgetMessage) {
        addErrorCard('budget.exhausted', budgetMessage)
        return 'other'
      }
    }
    const backendUp = await checkBackendHealthCached()
    if (!isOpenChat(conversationId)) return 'unwatched'
    const expired = backendUp && isSessionExpired
    addErrorCard(expired ? 'auth.session_expired' : 'connection.failed')
    return expired ? 'other' : 'network'
  }

  const linksRef = useRef(new Map<string, { connected: boolean; offers: NoteOffers }>())
  const gaveUpRef = useRef(new Set<string>())
  const showLinkOf = useCallback((conversationId: string | undefined): void => {
    const link = conversationId ? linksRef.current.get(conversationId) : undefined
    setIsConnected(link?.connected ?? false)
    setNoteOffers(link?.offers ?? NO_NOTE_OFFERS)
  }, [])

  const [pool] = useState<DriverPool>(() =>
    createDriverPool(
      (conversationId, projectId) => {
        budgetCheckedRef.current.delete(conversationId)
        const driverHooks: DriverHooks = {
          refreshAuth: () => hooksRef.current.refreshAuth(),
          onConnected: (connected, offers) => {
            linksRef.current.set(conversationId, { connected, offers })
            if (connected) gaveUpRef.current.delete(conversationId)
            if (isOpenChat(conversationId)) showLinkOf(conversationId)
          },
          onGaveUp: () => {
            gaveUpRef.current.add(conversationId)
            return hooksRef.current.onGaveUp(conversationId)
          },
          onOffline: () => hooksRef.current.onOffline(conversationId),
          onUnreadNotes: (text) => hooksRef.current.askNext(conversationId, text),
        }
        return createTurnDriver(conversationId, projectId, driverHooks)
      },
      (conversationId) => {
        linksRef.current.delete(conversationId)
        gaveUpRef.current.delete(conversationId)
      }
    )
  )

  const ensureDriver = useCallback(
    (conversationId: string): TurnDriver =>
      pool.ensure(conversationId, ownProjectOf(useChatStore.getState(), conversationId)),
    [pool]
  )

  const reconcileDrivers = useCallback((previousTurns?: Record<string, TurnView>): void => {
    const { currentConversation, conversations, turns } = useChatStore.getState()
    pool.reconcile({
      currentId: currentConversation?.id,
      turns,
      previousTurns,
      known: (id) => id === currentConversation?.id || conversations.some((conversation) => conversation.id === id),
      projectIdOf: (id) => ownProjectOf({ currentConversation, conversations }, id),
    })
  }, [pool])

  const redialGivenUp = useCallback((): void => {
    for (const conversationId of [...gaveUpRef.current]) {
      gaveUpRef.current.delete(conversationId)
      void pool.get(conversationId)?.connect()
    }
  }, [pool])

  useEffect(() => {
    if (currentConversationId && autoConnect && socketPermitted) ensureDriver(currentConversationId)
    reconcileDrivers()
    redialGivenUp()
    showLinkOf(currentConversationId)
  }, [currentConversationId, projectId, autoConnect, socketPermitted, ensureDriver, reconcileDrivers, redialGivenUp, showLinkOf])
  useEffect(
    () =>
      useChatStore.subscribe((state, previous) => {
        if (state.turns !== previous.turns || state.conversations !== previous.conversations) reconcileDrivers(previous.turns)
      }),
    [reconcileDrivers]
  )
  useEffect(() => () => pool.closeAll(), [pool])

  useEffect(() => {
    const driver = resumableTurn && pool.get(resumableTurn.conversationId)
    if (!resumableTurn || !isConnected || !driver) return
    const { turns, beginTurn } = useChatStore.getState()
    if (runningTurnIn(turns, resumableTurn.conversationId)) return
    beginTurn(resumableTurn.conversationId, resumableTurn.turnId)
    driver.deliver({
      type: 'attach',
      conversation_id: resumableTurn.conversationId,
      turn_id: resumableTurn.turnId,
      after_seq: 0,
    })
  }, [resumableTurn, isConnected, pool])

  useEffect(() => {
    registerStopStreamingHandler((turnId, shown) => {
      const conversationId = useChatStore.getState().currentConversation?.id
      if (conversationId) ensureDriver(conversationId).cancel(turnId, shown)
    })
    return () => registerStopStreamingHandler(null)
  }, [ensureDriver])

  const connect = useCallback(() => {
    const conversationId = useChatStore.getState().currentConversation?.id
    if (!conversationId) return
    const driver = pool.get(conversationId)
    if (driver) void driver.connect()
    else ensureDriver(conversationId)
  }, [ensureDriver, pool])
  useConnectionRecovery(connect)

  const deliverAsContext = useCallback(
    (conversationId: string, messageId: string, content: string, dataSourcesForMessage: string[] | null): void => {
      if (isOpenChat(conversationId)) noteSendIntent()
      ensureDriver(conversationId).deliver({
        type: 'user_message',
        conversation_id: conversationId,
        message_id: messageId,
        text: content,
        data_sources: dataSourcesForMessage,
        context_only: true,
        author_name: user?.name ?? user?.email ?? null,
      })
    },
    [user?.name, user?.email, ensureDriver, noteSendIntent]
  )

  const openAgentTurn = useCallback(
    (
      messageId: string,
      content: string,
      dataSourcesForMessage: string[] | null,
      conversationId: string | undefined,
      reasoningEffort?: ChatEffort,
      asked?: CanvasFocus,
      answerExcerpt?: AnswerExcerpt,
      appliedChange?: string
    ): boolean => {
      if (!conversationId) {
        addErrorCard('system.unknown', 'No active conversation')
        return false
      }
      const { canvas, subject, beside } = askContextOf(conversationId, asked)
      if (isOpenChat(conversationId)) keepAskedArea(messageId, !asked && canvas ? takeAskFrame(canvas.documentId) : null)
      const subjectName = subject?.filename?.trim() || subject?.title?.trim() || undefined
      const effort = reasoningEffort ?? useEffortStore.getState().levelForSend(conversationId)
      const posthogSessionId = getPosthogSessionId()
      notAskedYet.add(messageId)
      useChatStore.getState().beginTurn(conversationId, messageId, effort)
      capturePosthog('chat_message_sent', {
        has_attachments: sendMetadataOf(conversationId).messageFiles.length > 0,
        effort,
        data_source_count: dataSourcesForMessage?.length ?? null,
      })
      const clientTools = viewerClientTools()
      const readIn = answerReadIn()
      const computer = askedOnComputer()
      const question: UserMessage = {
        type: 'user_message',
        conversation_id: conversationId,
        message_id: messageId,
        text: content,
        data_sources: dataSourcesForMessage,
        focus_file_name: canvas ? canvas.fileName : subjectName || null,
        focus_shelf: canvas ? canvas.shelf : focusShelfOf(subject?.shelf),
        focus_document_id: canvas ? canvas.documentId : (subject?.resourceId ?? null),
        focus_version_id: canvas ? canvas.versionId : (subject?.versionId ?? null),
        focus_version_state: openVersionState(canvas ? canvas.versionState : subject?.versionState),
        ...(canvas ? { focus_region: canvas.region ? focusRegionOf(canvas.region) : null } : {}),
        ...(canvas?.element ? { focus_element: focusElementOf(canvas.element) } : {}),
        ...(canvas?.passage ? { focus_passage: focusPassageOf(canvas.passage) } : {}),
        ...(canvas?.replyInThread ? { reply_in_thread: true } : {}),
        reasoning_effort: effort,
        ...(posthogSessionId ? { posthog_session_id: posthogSessionId } : {}),
        ...(clientTools.length ? { client_tools: clientTools } : {}),
        ...(answerExcerpt ? { answer_excerpt: answerExcerpt.text } : {}),
        ...(beside ? { beside_document_id: beside.documentId, beside_file_name: beside.fileName } : {}),
        ...(readIn ? { answer_read_in: readIn } : {}),
        ...(appliedChange ? { trigger: { kind: 'change_applied', event_id: appliedChange } } : {}),
        ...(computer ? { asked_on_computer: computer } : {}),
      }
      const isWanted = () => useChatStore.getState().turns[messageId]?.phase === 'running'
      afterTemporarySettled(conversationId, () => {
        if (!isWanted()) return
        afterConnectorChoicesSaved(conversationId, {
          isWanted,
          start: () => ensureDriver(conversationId).ask(question),
          hold: () => hooksRef.current.onConnectorsNotSaved(conversationId, messageId),
        })
      })
      return true
    },
    [addErrorCard, ensureDriver]
  )

  const sendRuledMessage = useCallback(
    async (content: string, options: SendMessageOptions): Promise<SendMessageOutcome> => {
      const mentions = options.mentions ?? []
      const store = useChatStore.getState()
      const conversationId = store.currentConversation?.id ?? store.ensureSession?.()
      if (!conversationId) {
        addErrorCard('system.unknown', 'No active conversation')
        return { ok: false }
      }

      const { dataSourcesOnWire, messageFiles } = sendMetadataOf(conversationId)
      const messageId = uuidv4()

      const ensured = store._ensureConversationExists?.()
      const local = appendLocalUserMessage({
        id: messageId,
        role: 'user',
        content,
        timestamp: new Date(),
        messageType: 'user',
        messageFiles: messageFiles.length > 0 ? messageFiles : undefined,
        ...(options.answerExcerpt ? { answerExcerpt: options.answerExcerpt } : {}),
        mentions: mentions.map((mention) => ({ ...mention })),
      })
      const refused = (failure: SendMessageFailure): SendMessageOutcome => {
        local?.withdraw()
        return { ok: false, failure }
      }

      let ruling: AddresseeSet | null = null
      try {
        await ensured

        const response = await fetch(
          `/api/conversations/${encodeURIComponent(conversationId)}/messages`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              id: messageId,
              role: 'user',
              content,
              messageType: 'user',
              metadata: {
                ...(messageFiles.length > 0 ? { messageFiles } : {}),
                ...(options.answerExcerpt ? { answerExcerpt: options.answerExcerpt } : {}),
              },
              mentions: mentions.map((mention) => ({ targetId: mention.targetId })),
              ...(options.mentionNote ? { mentionNote: options.mentionNote } : {}),
            }),
          }
        )

        if (!response.ok) return refused(await readSendFailure(response))
        ruling = readAddresseeRuling(await response.json(), messageId)
      } catch {
        return refused({ reason: null, message: null })
      }

      if (!ruling) return refused({ reason: null, message: null })
      local?.settle({ addressees: ruling })

      if (!ruling.agent) {
        deliverAsContext(conversationId, messageId, content, dataSourcesOnWire)
        useChatStore.getState().maybeGenerateConversationName(conversationId)
        return { ok: true, addressees: ruling }
      }

      const started = openAgentTurn(
        messageId,
        content,
        dataSourcesOnWire,
        conversationId,
        options.reasoningEffort,
        undefined,
        options.answerExcerpt
      )
      return { ok: started, addressees: ruling }
    },
    [addErrorCard, deliverAsContext, openAgentTurn]
  )

  const ask = useCallback(
    (content: string, options?: SendMessageOptions, askedIn?: string): boolean => {
      const { dataSourcesOnWire, messageFiles } = sendMetadataOf(
        askedIn ?? useChatStore.getState().currentConversation?.id
      )
      const message = addUserMessage(
        content,
        {
          messageFiles,
          answerExcerpt: options?.answerExcerpt,
          replacesMessageId: options?.replacesMessageId,
        },
        askedIn
      )
      return openAgentTurn(
        message.id,
        content,
        dataSourcesOnWire,
        askedIn ?? useChatStore.getState().currentConversation?.id,
        options?.reasoningEffort,
        options?.canvas,
        options?.answerExcerpt,
        options?.appliedChange
      )
    },
    [addUserMessage, openAgentTurn]
  )

  const sendMessage = useCallback(
    (content: string, options?: SendMessageOptions): boolean | Promise<SendMessageOutcome> => {
      if (!content.trim()) return false
      const ruled = Boolean(options?.mentions?.length) || options?.awaitingHuman
      return ruled ? sendRuledMessage(content, options ?? {}) : ask(content, options)
    },
    [ask, sendRuledMessage]
  )

  const steer = useCallback(
    ({ text, focusRegion, onLeftover }: CanvasChatSteer): boolean => {
      const { currentConversation, turns } = useChatStore.getState()
      const running = runningTurnIn(turns, currentConversation?.id)
      const driver = pool.get(running?.conversationId)
      if (!text.trim() || !running || !driver) return false
      const { conversationId } = running
      const pointedAt = openCanvasFocus()
      const canvas = pointedAt ? { ...pointedAt, region: focusRegion ?? pointedAt.region } : undefined
      const askNext = onLeftover && ((leftover: string): void => {
        if (isOpenChat(conversationId)) return onLeftover(leftover)
        if (chatInStore(conversationId)) ask(leftover, { canvas }, conversationId)
      })
      return driver.steer(running.turnId, text.trim(), { focusRegion, onLeftover: askNext })
    },
    [ask, pool]
  )
  const withdrawNote = useCallback(
    (steerId: string): void => {
      const { currentConversation, turns } = useChatStore.getState()
      const running = runningTurnIn(turns, currentConversation?.id)
      if (running) pool.get(running.conversationId)?.withdrawSteer(running.turnId, steerId)
    },
    [pool]
  )
  useEffect(() => {
    askNextRef.current = (conversationId, text) => {
      if (!chatInStore(conversationId)) return
      const open = isOpenChat(conversationId)
      if (open) void sendMessage(text)
      else ask(text, undefined, conversationId)
      const { conversations, currentConversation } = useChatStore.getState()
      const chat = open ? currentConversation : conversations.find(({ id }) => id === conversationId)
      const question = chat?.messages.findLast((message) => message.messageType === 'user')
      if (question) askedFromNotes.add(question.id)
    }
  }, [ask, sendMessage])

  useEffect(() => {
    if (!noteOffers.subagents || !ownsRunningTurn) return
    const ofRunningTurn = (act: (driver: TurnDriver, turnId: string) => void): void => {
      const { currentConversation, turns } = useChatStore.getState()
      const running = runningTurnIn(turns, currentConversation?.id)
      const driver = pool.get(running?.conversationId)
      if (running && driver) act(driver, running.turnId)
    }
    return offerSubagentControls({
      say: (subagentRunId, text) => ofRunningTurn((driver, turnId) => driver.steer(turnId, text, { subagentRunId })),
      stop: (subagentRunId) => ofRunningTurn((driver, turnId) => driver.stopSubagent(turnId, subagentRunId)),
    })
  }, [noteOffers.subagents, ownsRunningTurn, pool])

  useEffect(() => registerCanvasChatSteerer((request) => steer(request)), [steer])
  useEffect(
    () =>
      registerCanvasChatSender((question) => {
        const sent = sendMessage(question.text, { reasoningEffort: question.effort, canvas: question.focus })
        const { currentConversation, currentUserMessageId } = useChatStore.getState()
        if (sent !== true || !currentConversation || !currentUserMessageId) return null
        return { conversationId: currentConversation.id, turnId: currentUserMessageId }
      }),
    [sendMessage]
  )

  const respondToInteraction = useCallback<RespondToInteraction>(
    (response, to) => {
      const { pendingInteraction: waiting, currentConversation, beginTurn } = useChatStore.getState()
      const pending = to ?? waiting ?? openQuestionIn(currentConversation?.messages)
      if (!pending || !currentConversation) return
      const prompt = currentConversation.messages.findLast(
        (m) => m.messageType === 'prompt' && m.promptId === pending.interactionId
      )
      if (prompt) respondToPrompt(prompt.id, response)
      const answer = answerTo(pending, currentConversation.id, response)
      const driver = ensureDriver(currentConversation.id)
      if (waiting) return driver.deliver(answer)
      const turnId = replyTurnId(currentConversation.id, pending)
      beginTurn(currentConversation.id, turnId)
      driver.reply(turnId, answer)
    },
    [respondToPrompt, ensureDriver]
  )

  return {
    sendMessage,
    respondToInteraction,
    noteSendIntent,
    isLoading,
    pendingInteraction,
    steer,
    canSteer: noteOffers.steer,
    withdrawNote: noteOffers.withdraw && ownsRunningTurn ? withdrawNote : undefined,
  }
}
