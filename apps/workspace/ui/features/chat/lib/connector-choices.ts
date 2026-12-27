'use client'

import { create } from 'zustand'
import { ApiRequestError } from '@/adapters/api/api-error'
import { readChatConnectors, switchChatConnector } from '@/adapters/api/connector-chat-client'
import type { ConnectorChatState } from '@/lib/connectors/wire'
import { isConversationOnServer, whenConversationOnServer } from '../conversation-on-server'
import { onCreateReport } from './temporary-created'

type Choices = Readonly<Record<string, boolean>>

interface ConnectorChoiceState {
  draft: Choices
  unsaved: Readonly<Record<string, Choices>>
  saved: Readonly<Record<string, Choices>>
}

export type ChoiceOutcome = 'kept' | 'saved' | 'refused' | 'not-saved'

const NOTHING: Choices = {}

export const useConnectorChoices = create<ConnectorChoiceState>(() => ({ draft: NOTHING, unsaved: {}, saved: {} }))

const { getState, setState } = useConnectorChoices

/** A connector is on in a chat until the person switches it off there. */
export function isConnectorOn(state: ConnectorChoiceState, conversationId: string | null | undefined, connectorId: string): boolean {
  if (!conversationId) return state.draft[connectorId] ?? true
  const draft = isConversationOnServer(conversationId) ? NOTHING : state.draft
  return state.unsaved[conversationId]?.[connectorId] ?? draft[connectorId] ?? state.saved[conversationId]?.[connectorId] ?? true
}

function keepSavedChoices(conversationId: string, { connectors }: ConnectorChatState): void {
  const saved = Object.fromEntries(connectors.map(({ id, on }) => [id, on]))
  setState((state) => ({ saved: { ...state.saved, [conversationId]: saved } }))
}

export async function readSavedChoices(conversationId: string): Promise<void> {
  const before = getState().saved[conversationId]
  const read = await readChatConnectors(conversationId)
  const savedMeanwhile = getState().saved[conversationId] !== before
  if (!savedMeanwhile) keepSavedChoices(conversationId, read)
}

function claimDraft(conversationId: string): void {
  setState(({ draft, unsaved }) =>
    draft === NOTHING ? {} : { draft: NOTHING, unsaved: { ...unsaved, [conversationId]: { ...draft, ...unsaved[conversationId] } } }
  )
}

function settle(conversationId: string, connectorId: string, on: boolean): void {
  setState(({ unsaved }) => {
    const { [connectorId]: chosen, ...rest } = unsaved[conversationId] ?? NOTHING
    if (chosen !== on) return {}
    const { [conversationId]: _settled, ...others } = unsaved
    return { unsaved: Object.keys(rest).length > 0 ? { ...others, [conversationId]: rest } : others }
  })
}

const isRefusal = (error: unknown): boolean =>
  error instanceof ApiRequestError &&
  (error.status === 403 || error.status === 404) &&
  error.reason !== 'CONVERSATION_NOT_CREATED'

async function saveAll(conversationId: string): Promise<ChoiceOutcome> {
  let outcome: ChoiceOutcome = 'saved'
  for (;;) {
    const next = Object.entries(getState().unsaved[conversationId] ?? NOTHING).at(0)
    if (!next) return outcome
    const [connectorId, on] = next
    try {
      keepSavedChoices(conversationId, await switchChatConnector(conversationId, { connectorId, on }))
    } catch (error) {
      if (!isRefusal(error)) return 'not-saved'
      outcome = 'refused'
    }
    settle(conversationId, connectorId, on)
  }
}

const saving = new Map<string, Promise<ChoiceOutcome>>()

function save(conversationId: string): Promise<ChoiceOutcome> {
  const running = saving.get(conversationId)
  if (running) return running
  const started = saveAll(conversationId).finally(() => saving.delete(conversationId))
  saving.set(conversationId, started)
  return started
}

export async function chooseConnector(
  conversationId: string | null | undefined,
  connectorId: string,
  on: boolean
): Promise<ChoiceOutcome> {
  if (!conversationId) {
    setState(({ draft }) => ({ draft: { ...draft, [connectorId]: on } }))
    return 'kept'
  }
  const onServer = isConversationOnServer(conversationId)
  if (!onServer) claimDraft(conversationId)
  setState(({ unsaved }) => ({
    unsaved: { ...unsaved, [conversationId]: { ...unsaved[conversationId], [connectorId]: on } },
  }))
  return onServer ? save(conversationId) : 'kept'
}

function whenCreated(conversationId: string): Promise<boolean> {
  return new Promise((resolve) => {
    const stop = onCreateReport((id, report) => {
      if (id !== conversationId || report.type !== 'create.failed') return
      stop()
      resolve(false)
    })
    whenConversationOnServer(conversationId, () => {
      stop()
      resolve(true)
    })
  })
}

export interface WaitingTurn {
  start: () => void
  hold: () => void
  /** False once the person stopped it while it waited. */
  isWanted: () => boolean
}

/** Starts a turn only once the server knows which connectors this chat may use. */
export function afterConnectorChoicesSaved(conversationId: string, turn: WaitingTurn): void {
  if (!isConversationOnServer(conversationId)) claimDraft(conversationId)
  if (!getState().unsaved[conversationId]) return turn.start()
  void whenCreated(conversationId)
    .then((created) => (created ? save(conversationId) : 'not-saved'))
    .then((outcome) => {
      if (!turn.isWanted()) return
      if (outcome === 'not-saved') turn.hold()
      else turn.start()
    })
}

onCreateReport((conversationId, report) => {
  if (report.type === 'create.started') claimDraft(conversationId)
  if (report.type === 'row.created' && getState().unsaved[conversationId]) void save(conversationId)
})

export function resetConnectorChoices(): void {
  saving.clear()
  setState({ draft: NOTHING, unsaved: {}, saved: {} })
}
