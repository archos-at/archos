import { v4 as uuidv4 } from 'uuid'
import { createTurnSocket, type OpenTurn } from '@/adapters/api/turn-socket'
import { browserPageLifecycle, isActive, sleptThrough } from '@/adapters/api/page-lifecycle'
import type { ClientMessage, ShownAnswer, WireEvent } from '@/adapters/api/wire-v2'
import { invalidateHealthCache } from '@/shared/hooks/use-backend-health'
import { isSteerRead, isSteerReceived, type TurnView } from '@/lib/turns/turn-fold'
import { joinTexts } from '../join-texts'
import { watchRestoring } from '../connection-restoring'
import { useChatStore } from '../store'
import { focusRegionOf, type CanvasFocusRegion } from './canvas-bridge'
import { endFailedTurn, endInterruptedTurn, ending } from './turn-endings'
import { stagesExpected } from './turn-projection'
import type { InteractionResponse } from './turn-selectors'
import { dropViewerActions, newViewerActions, proposeViewerAction, releaseViewerActions } from './viewer-actions'

export const DELTA_FLUSH_MS = 100

const STAGE_WIRE_TTL_MS = 10 * 60_000

const MAX_CONSECUTIVE_AUTH_EXPIRED = 3

const MAX_WAITING = 8

const MAX_STEER_CHARS_ON_WIRE = 2_000

export const ACK_TIMEOUT_MS = 15_000

const ACK_MISSES_BEFORE_GIVING_UP = 2

const SILENT_DROPS_BEFORE_GIVING_UP = 2

type Rejection = Extract<WireEvent, { type: 'CUSTOM'; name: 'rejected' }>
export type UserMessage = Extract<ClientMessage, { message_id: string }>

export type ConnectionFailure = 'network' | 'other' | 'unwatched'

export interface NoteOffers {
  steer: boolean
  withdraw: boolean
  /** Write to one subagent, and stop one. */
  subagents: boolean
}

export const NO_NOTE_OFFERS: NoteOffers = { steer: false, withdraw: false, subagents: false }

export interface DriverHooks {
  refreshAuth: () => Promise<void>
  onConnected: (connected: boolean, offers: NoteOffers) => void
  onGaveUp: () => Promise<ConnectionFailure>
  onOffline: () => void
  /** Notes the turn answered without reading: together they are the next question. */
  onUnreadNotes: (text: string) => void
}

export interface TurnDriver {
  conversationId: string
  projectId: string | undefined
  connect: () => Promise<void>
  close: () => void
  busy: () => boolean
  ask: (message: UserMessage) => void
  reply: (turnId: string, message: InteractionResponse) => void
  deliver: (message: ClientMessage) => void
  cancel: (turnId: string, shown?: ShownAnswer) => void
  stopSubagent: (turnId: string, runId: string) => void
  steer: (turnId: string, text: string, options?: SteerOptions) => boolean
  withdrawSteer: (turnId: string, steerId: string) => void
}

export interface SteerOptions {
  focusRegion?: CanvasFocusRegion | null
  subagentRunId?: string
  onLeftover?: (text: string) => void
}

interface SentSteer {
  turnId: string
  message: Extract<ClientMessage, { steer_id: string; text: string }>
  onLeftover?: (text: string) => void
}

const store = () => useChatStore.getState()

/** Turns that show as running while their question still waits to go out: the server cannot be asked for them yet. */
export const notAskedYet = new Set<string>()

export const createTurnDriver = (conversationId: string, projectId: string | undefined, hooks: DriverHooks): TurnDriver => {
  const unacknowledged = new Map<string, ClientMessage>()
  const ackDeadlines = new Map<string, ReturnType<typeof setTimeout>>()
  const ackMisses = new Map<string, number>()
  const silentDrops = new Map<string, number>()
  const sent = new Map<string, ClientMessage>()
  const waiting: ClientMessage[] = []
  const finishedAt = new Map<string, number>()
  const gapsAttached = new Map<string, number>()
  let buffer: WireEvent[] = []
  let flushTimer: ReturnType<typeof setTimeout> | null = null
  let authExpired = 0
  let socketOpen = false
  const steers = new Map<string, SentSteer>()
  const withdrawals = new Map<string, { turnId: string; text: string }>()
  let offers = NO_NOTE_OFFERS
  let stopWatchingNotes: (() => void) | null = null
  const asked = new Set<string>()
  const replies = new Map<string, string>()

  const keyOf = (message: ClientMessage): string =>
    `${message.type}:${'turn_id' in message ? message.turn_id : message.message_id}`

  const lifecycle = browserPageLifecycle()

  const openTurns = (): OpenTurn[] => {
    const now = Date.now()
    return Object.values(store().turns).flatMap((view): OpenTurn[] => {
      if (view.conversationId !== conversationId || unacknowledged.has(view.turnId)) return []
      if (ending.has(view.turnId) || notAskedYet.has(view.turnId)) return []
      if (view.phase === 'running') return [{ turnId: view.turnId, lastSeq: view.lastSeq }]
      const finished = finishedAt.get(view.turnId)
      const stagesPending =
        view.phase === 'finished' &&
        view.outcome !== 'cancelled' &&
        finished !== undefined &&
        now - finished < STAGE_WIRE_TTL_MS &&
        Object.keys(view.stages).length < stagesExpected(view)
      return stagesPending ? [{ turnId: view.turnId, lastSeq: view.lastSeq, settled: true }] : []
    })
  }

  const forget = (turnId: string): void => {
    unacknowledged.delete(turnId)
    clearTimeout(ackDeadlines.get(turnId))
    ackDeadlines.delete(turnId)
    ackMisses.delete(turnId)
  }

  const awaitAck = (turnId: string): void => {
    clearTimeout(ackDeadlines.get(turnId))
    const armedAt = Date.now()
    ackDeadlines.set(turnId, setTimeout(() => missedAck(turnId, armedAt), ACK_TIMEOUT_MS))
  }

  function missedAck(turnId: string, armedAt: number): void {
    ackDeadlines.delete(turnId)
    if (!unacknowledged.has(turnId)) return
    if (!isActive(lifecycle) || sleptThrough(armedAt, ACK_TIMEOUT_MS)) return awaitAck(turnId)
    const misses = (ackMisses.get(turnId) ?? 0) + 1
    if (misses >= ACK_MISSES_BEFORE_GIVING_UP) {
      forget(turnId)
      const view = store().turns[turnId]
      if (view?.phase === 'running') endFailedTurn(view, { code: 'agent.no_response' })
      return
    }
    ackMisses.set(turnId, misses)
    if (socketOpen) socket.reconnect()
    awaitAck(turnId)
  }

  const silent = (turnIds: readonly string[]): void => {
    flush()
    for (const turnId of turnIds) {
      const drops = (silentDrops.get(turnId) ?? 0) + 1
      silentDrops.set(turnId, drops)
      const view = store().turns[turnId]
      if (drops < SILENT_DROPS_BEFORE_GIVING_UP || view?.phase !== 'running') continue
      silentDrops.delete(turnId)
      endInterruptedTurn(view)
    }
  }

  const socket = createTurnSocket({
    conversationId,
    projectId,
    openTurns,
    refreshAuth: hooks.refreshAuth,
    onEvent: (event) => receive(event),
    onSilent: silent,
    onStatus: watchRestoring(conversationId, (status) => {
      socketOpen = status === 'open'
      if (socketOpen) offers = {
          steer: socket.accepts('steer'),
          withdraw: socket.accepts('withdraw_steer'),
          subagents: socket.accepts('steer.subagent_run_id') && socket.accepts('cancel_turn.subagent_run_id'),
        }
      hooks.onConnected(socketOpen, offers)
      if (status === 'open') opened()
      else if (status === 'offline') hooks.onOffline()
      else if (status === 'failed' || status === 'incompatible' || status === 'outdated') gaveUp(status)
    }),
  })

  const deliver = (message: ClientMessage): void => {
    if (message.type !== 'user_message' || message.context_only) sent.set(keyOf(message), message)
    if (socket.send(message)) return
    waiting.push(message)
    if (waiting.length > MAX_WAITING) waiting.shift()
  }

  const opened = (): void => {
    invalidateHealthCache()
    store().dismissConnectionErrors(conversationId)
    for (const message of unacknowledged.values()) socket.send(message)
    for (const message of waiting.splice(0)) deliver(message)
    for (const [steerId, { turnId }] of withdrawals) sendWithdrawal(turnId, steerId)
    for (const [steerId, note] of steers) {
      if (withdrawals.has(steerId)) continue
      const view = store().turns[note.turnId]
      if (view && !isSteerReceived(view, steerId) && !view.steers?.[steerId]?.later) socket.send(note.message)
    }
  }

  const sendWithdrawal = (turnId: string, steerId: string): void => {
    socket.send({ type: 'withdraw_steer', conversation_id: conversationId, turn_id: turnId, steer_id: steerId })
  }

  const withdrawn = (steerId: string): void => {
    const text = withdrawals.get(steerId)?.text
    steers.delete(steerId)
    withdrawals.delete(steerId)
    if (text !== undefined) store().returnToComposer(conversationId, text, { byPress: true })
  }

  const runningTurns = (): TurnView[] =>
    Object.values(store().turns).filter((view) => view.conversationId === conversationId && view.phase === 'running')

  const endEverything = (): void => {
    flush()
    for (const turnId of [...unacknowledged.keys()]) forget(turnId)
    waiting.length = 0
    for (const view of runningTurns()) endInterruptedTurn(view)
  }

  const gaveUp = (status: 'failed' | 'incompatible' | 'outdated'): void => {
    if (status === 'outdated') store().addErrorCard('connection.client_outdated')
    else if (status === 'incompatible') store().addErrorCard('connection.server_incompatible')
    if (status !== 'failed') return endEverything()
    void hooks.onGaveUp().then((cause) => {
      if (cause !== 'network' && !socketOpen) endEverything()
    })
  }

  const settleNotes = (turnId: string, view: TurnView | undefined): void => {
    const unread: string[] = []
    const wantedBack: string[] = []
    const answered = view?.phase === 'finished' && view.outcome !== 'cancelled' && view.outcome !== 'awaiting_input'
    for (const [steerId, { turnId: written, message, onLeftover }] of [...steers]) {
      if (written !== turnId) continue
      steers.delete(steerId)
      const wanted = withdrawals.delete(steerId)
      if (view && isSteerRead(view, steerId)) continue
      if (wanted) wantedBack.push(message.text)
      else if (!onLeftover) unread.push(message.text)
      else if (answered) setTimeout(() => onLeftover(message.text), 0)
    }
    if (wantedBack.length > 0) setTimeout(() => store().returnToComposer(conversationId, joinTexts(...wantedBack)), 0)
    if (unread.length === 0) return
    const text = joinTexts(...unread)
    setTimeout(() => (answered ? hooks.onUnreadNotes(text) : store().returnToComposer(conversationId, text)), 0)
  }

  /** However a turn ends (answered, stopped, failed, lost), its notes are settled here and nowhere else. */
  const watchNotes = (): void => {
    stopWatchingNotes ??= useChatStore.subscribe((state, previous) => {
      if (state.turns === previous.turns) return
      for (const turnId of new Set([...steers.values()].map((note) => note.turnId))) {
        const view = state.turns[turnId]
        if (view?.phase !== 'running') settleNotes(turnId, view ?? previous.turns[turnId])
      }
      if (steers.size > 0) return
      stopWatchingNotes?.()
      stopWatchingNotes = null
    })
  }

  const react = (previous: TurnView | undefined, view: TurnView | undefined): void => {
    if (!view) return
    if (asked.has(view.turnId) && view.messageId) {
      for (const call of newViewerActions(previous?.viewerActions, view.viewerActions)) {
        proposeViewerAction(view.messageId, call)
      }
      const ended = view.phase !== 'running' && (previous === undefined || previous.phase === 'running')
      if (ended && view.phase === 'finished' && view.outcome === 'answered' && view.text) {
        void releaseViewerActions(view.messageId, () => store().currentConversation?.id === conversationId)
      } else if (ended) {
        dropViewerActions(view.messageId)
      }
    }
    if (view.gap && gapsAttached.get(view.turnId) !== view.lastSeq) {
      gapsAttached.set(view.turnId, view.lastSeq)
      socket.send({ type: 'attach', conversation_id: conversationId, turn_id: view.turnId, after_seq: view.lastSeq })
    }
    if (view.phase === 'failed' && previous?.phase !== 'failed') endFailedTurn(view)
  }

  const flush = (): void => {
    if (flushTimer) clearTimeout(flushTimer)
    flushTimer = null
    const events = buffer
    buffer = []
    if (events.length === 0) return
    const before = store().turns
    store().applyTurnEvents(events)
    const after = store().turns
    for (const turnId of new Set(events.map((event) => event.turn_id))) react(before[turnId], after[turnId])
  }

  const refuse = (turnId: string, message: string | null | undefined): void => {
    forget(turnId)
    store().dropTurn(turnId)
    store().addErrorCard('agent.response_failed', message ?? undefined, undefined, conversationId)
  }

  const lost = (turnId: string): void => {
    flush()
    forget(turnId)
    const view = store().turns[turnId]
    if (view?.phase === 'running') endInterruptedTurn(view)
    else if (view) store().dropTurn(turnId)
  }

  const startTurn = (turnId: string, message: ClientMessage): void => {
    asked.add(turnId)
    unacknowledged.set(turnId, message)
    awaitAck(turnId)
    if (!socket.send(message)) void socket.connect()
  }

  const rejected = ({ turn_id: rejectedId, value }: Rejection): void => {
    const replyId = value.of === 'interaction_response' ? replies.get(rejectedId) : undefined
    const turnId = replyId ?? rejectedId
    const view = store().turns[turnId]
    if (value.of === 'withdraw_steer' && value.code !== 'auth_expired') return
    if (value.of === 'steer' && value.code !== 'auth_expired') {
      for (const [steerId, note] of steers) {
        if (note.turnId === turnId && view && !isSteerReceived(view, steerId)) store().deferSteer(turnId, steerId)
      }
      return
    }
    switch (value.code) {
      case 'auth_expired': {
        authExpired += 1
        if (authExpired > MAX_CONSECUTIVE_AUTH_EXPIRED) {
          authExpired = 0
          store().addErrorCard('auth.session_expired')
          forget(turnId)
          if (view?.phase === 'running') store().failTurn(turnId)
          return
        }
        const refused = sent.get(`${value.of}:${turnId}`)
        if (refused) waiting.push(refused)
        socket.close()
        void socket.connect()
        return
      }
      case 'duplicate_turn':
        forget(turnId)
        socket.send({ type: 'attach', conversation_id: conversationId, turn_id: turnId, after_seq: view?.lastSeq ?? 0 })
        return
      case 'turn_not_found':
        if (value.of === 'cancel_turn') store().keepStoppedAnswer(turnId)
        return lost(turnId)
      case 'conversation_mismatch':
      case 'invalid_message':
        if (value.of === 'attach' || value.of === 'cancel_turn') return lost(turnId)
        if (value.of === 'user_message' || replyId) refuse(turnId, value.message)
        return
      case 'not_asker':
      case 'no_pending_interaction':
        if (replyId) refuse(replyId, value.message)
        return
    }
  }

  function receive(event: WireEvent): void {
    if (unacknowledged.has(event.turn_id)) {
      ackMisses.delete(event.turn_id)
      awaitAck(event.turn_id)
    }
    if (event.type === 'CUSTOM' && event.name === 'rejected') return rejected(event)
    silentDrops.delete(event.turn_id)
    if (event.type === 'RUN_STARTED') {
      forget(event.turn_id)
      authExpired = 0
    }
    if (event.type === 'RUN_FINISHED') finishedAt.set(event.turn_id, Date.now())
    buffer.push(event)
    if (event.type !== 'TEXT_MESSAGE_CONTENT') flush()
    else flushTimer ??= setTimeout(flush, DELTA_FLUSH_MS)
    if (event.type === 'CUSTOM' && event.name === 'steer_withdrawn') withdrawn(event.value.steer_id)
  }

  return {
    conversationId,
    projectId,
    connect: socket.connect,
    close: () => {
      flush()
      for (const turnId of [...unacknowledged.keys()]) forget(turnId)
      stopWatchingNotes?.()
      stopWatchingNotes = null
      socket.close()
    },
    busy: () =>
      unacknowledged.size > 0 ||
      waiting.length > 0 ||
      openTurns().length > 0 ||
      runningTurns().some(({ turnId }) => notAskedYet.has(turnId)),
    ask: (message) => {
      notAskedYet.delete(message.message_id)
      startTurn(message.message_id, message)
    },
    reply: (turnId, message) => {
      replies.set(message.turn_id, turnId)
      startTurn(turnId, message)
    },
    deliver,
    cancel: (turnId, shown) => {
      flush()
      forget(turnId)
      deliver({ type: 'cancel_turn', conversation_id: conversationId, turn_id: turnId, ...(shown && { shown }) })
    },
    stopSubagent: (turnId, runId) => {
      if (offers.subagents) socket.send({ type: 'cancel_turn', conversation_id: conversationId, turn_id: turnId, subagent_run_id: runId })
    },
    steer: (turnId, text, options) => {
      const subagentRunId = options?.subagentRunId
      if (!offers.steer || (subagentRunId && !offers.subagents)) return false
      const steerId = uuidv4()
      const message: SentSteer['message'] = {
        type: 'steer',
        conversation_id: conversationId,
        turn_id: turnId,
        steer_id: steerId,
        text,
        ...(options?.focusRegion ? { focus_region: focusRegionOf(options.focusRegion) } : {}),
        ...(subagentRunId ? { subagent_run_id: subagentRunId } : {}),
      }
      steers.set(steerId, { turnId, message, onLeftover: options?.onLeftover })
      watchNotes()
      store().noteSteerSent(turnId, steerId, text, subagentRunId)
      if (text.length <= MAX_STEER_CHARS_ON_WIRE) socket.send(message)
      else store().deferSteer(turnId, steerId)
      return true
    },
    withdrawSteer: (turnId, steerId) => {
      const note = store().turns[turnId]?.steers?.[steerId]
      if (!offers.withdraw || !note || note.round !== undefined || withdrawals.has(steerId)) return
      withdrawals.set(steerId, { turnId, text: steers.get(steerId)?.message.text ?? note.text })
      store().noteSteerWithdrawing(turnId, steerId)
      sendWithdrawal(turnId, steerId)
    },
  }
}
