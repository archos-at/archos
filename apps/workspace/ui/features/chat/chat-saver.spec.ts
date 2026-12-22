import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ApiRequestError } from '@/adapters/api/api-error'
import { act, renderHook } from '@testing-library/react'
import { resetConversationsOnServer } from './conversation-on-server'
import type { ChatMessage, ChatStore, Conversation } from './types'
import { mergeRemoteMessages } from './lib/remote-message-merge'
import { addUnsaved, resetUnsaved, restoreUnsaved, unsavedChat, unsavedChatIds, useUnsavedNote } from './lib/unsaved-chats'

const anna = { userId: 'anna', organizationId: 'office' }
const session = vi.hoisted(() => ({ now: { userId: 'anna', organizationId: 'office' } as unknown }))
const server = vi.hoisted(() => ({ down: null as (() => Error) | null, chats: new Set<string>(), created: [] as unknown[], messages: [] as string[], log: [] as string[] }))

vi.mock('@/shared/session/who-is-signed-in', () => ({ whoIsSignedIn: async () => session.now }))

vi.mock('./lib/conversations-client-access', () => {
  const taking = (what: string, act: () => void) => async () => {
    server.log.push(what)
    if (server.down) throw server.down()
    act()
    return {}
  }
  return {
    isRightsLost: (error: unknown) => error instanceof Error && error.name === 'ConversationRightsLostError',
    getConversationsClient: async () => ({
      create: (id: string, ...rest: unknown[]) =>
        taking('chat', () => {
          server.chats.add(id)
          server.created.push(rest.at(-1))
        })(),
      createMessage: (id: string, { id: messageId }: { id: string }) =>
        taking(messageId, () => {
          if (!server.chats.has(id)) throw new ApiRequestError('no chat', 404)
          if (!server.messages.includes(messageId)) server.messages.push(messageId)
        })(),
      updateMessageProvenance: (_id: string, messageId: string) => taking(`${messageId} provenance`, () => {})(),
    }),
  }
})

import { startChatSaver } from './chat-saver'
import { setPageOwner } from '@/shared/session/page-owner'
import { createConversationPersistenceSlice, forgetServerConversation } from './stores/conversation-persistence'

const message = (id: string, role: 'user' | 'assistant', at: number): ChatMessage =>
  ({ id, role, content: id, timestamp: new Date(at), messageType: role === 'user' ? 'user' : 'agent_response' }) as ChatMessage

const question = message('question', 'user', 1_000)
const answer = message('answer', 'assistant', 2_000)
let id = ''
let chatNumber = 0
const lock = vi.fn()
const gone = vi.fn()
let stopWatching: () => void = () => {}
let stopSaving: () => void = () => {}
let create: ChatStore['_createUnsavedChat']

function startSaving(): void {
  stopSaving()
  stopSaving = startChatSaver({ ensure: (chatId, chat) => create(chatId, chat), lock, gone })
}

function openChat(temporary?: boolean) {
  const conversation = { id, userId: 'anna', projectId: 'p1', title: 'Raumhöhe', temporary, messages: [question, answer] } as unknown as Conversation
  const state = { currentConversation: conversation, conversations: [conversation], currentUserId: 'anna', _lockConversation: lock, _forgetGoneConversation: gone } as unknown as ChatStore
  Object.assign(state, createConversationPersistenceSlice(vi.fn(), () => state, undefined as never))
  create = state._createUnsavedChat
  return state
}

const refusals: [string, () => Error][] = [
  ['the connection is gone or the person is signed out', () => new TypeError('Failed to fetch')],
  ['the server fails', () => new ApiRequestError('failed', 500)],
]

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  id = `s_${++chatNumber}`
  Object.assign(server, { down: null, chats: new Set(), created: [], messages: [], log: [] })
  session.now = anna
  setPageOwner(anna)
  openChat()
  startSaving()
  lock.mockClear()
  gone.mockClear()
})

function reopenTheApp(owner = anna): void {
  const kept = localStorage.getItem(`chat-unsaved:${id}`)
  resetUnsaved()
  resetConversationsOnServer()
  forgetServerConversation(id)
  if (kept) localStorage.setItem(`chat-unsaved:${id}`, kept)
  stopWatching()
  stopWatching = restoreUnsaved(owner)
}

async function savedAfterReopening(): Promise<void> {
  startSaving()
  await vi.advanceTimersByTimeAsync(10)
}

const noteNow = () => renderHook(() => useUnsavedNote(id)).result.current

afterEach(() => {
  stopWatching()
  stopSaving()
  resetUnsaved()
  forgetServerConversation(id)
  vi.useRealTimers()
  vi.restoreAllMocks()
})

it.each(refusals)('saves chat, question and answer in order and once, after a time when %s', async (_why, error) => {
  const chat = openChat()
  server.down = error
  await chat._appendMessage(question)
  await chat._appendMessage(answer)
  expect(server.messages).toEqual([])
  expect(unsavedChat(id)?.refused).toBe(true)

  server.down = null
  server.log = []
  await vi.advanceTimersByTimeAsync(60_000)
  expect(server.log).toEqual(['chat', 'question', 'answer'])
  expect(unsavedChatIds()).toEqual([])

  await vi.advanceTimersByTimeAsync(300_000)
  expect(server.log).toHaveLength(3)
})

it('keeps what a closed tab had not saved, and saves it when the same person opens the app again', async () => {
  server.down = () => new TypeError('Failed to fetch')
  await openChat()._appendMessage(question)
  server.down = null
  reopenTheApp()
  await savedAfterReopening()
  expect(server.messages).toEqual(['question'])
  expect(localStorage.getItem(`chat-unsaved:${id}`)).toBeNull()
})

it.each([
  ['another person', { userId: 'bert', organizationId: 'office' }],
  ['another office', { userId: 'anna', organizationId: 'elsewhere' }],
])('sends nothing again as %s', async (_who, identity) => {
  server.down = () => new TypeError('Failed to fetch')
  const chat = openChat()
  await chat._appendMessage(question)
  server.down = null
  server.log = []
  session.now = identity
  await vi.advanceTimersByTimeAsync(120_000)
  expect(server.log).toEqual([])

  reopenTheApp(identity)
  expect(unsavedChatIds()).toEqual([])
})

it.each([400, 413, 422])('keeps saying that a message is lost when the server never takes it (%s), and saves the rest', async (status) => {
  const chat = openChat()
  await chat._appendMessage(answer)
  server.down = () => new ApiRequestError('never', status)
  await chat._appendMessage(question)
  server.down = null
  expect(unsavedChatIds()).toEqual([])
  expect(noteNow()).toBe('lost-message')

  reopenTheApp()
  await openChat()._appendMessage(message('next', 'user', 3_000))
  expect(server.messages).toEqual(['answer', 'next'])
  expect(noteNow()).toBe('lost-message')
})

it('never creates a chat again that the server had: deleted elsewhere, it goes from here too', async () => {
  await openChat()._appendMessage(question)
  server.down = () => new TypeError('Failed to fetch')
  await openChat()._appendMessage(answer)
  reopenTheApp()

  server.down = null
  server.chats.clear()
  server.log = []
  await savedAfterReopening()
  expect(server.log).toEqual(['answer'])
  expect(gone).toHaveBeenCalledWith(id, null)
})

it('saves an error card at once or not at all, so an old failure never turns up under an answer', async () => {
  const card = { ...message('card', 'assistant', 3_000), messageType: 'error' } as ChatMessage
  const chat = openChat()
  await chat._appendMessage(card)
  expect(server.messages).toEqual(['card'])

  server.down = () => new TypeError('Failed to fetch')
  await chat._appendMessage({ ...card, id: 'alone' })
  expect(unsavedChatIds()).toEqual([])
  await chat._appendMessage(question)
  await chat._appendMessage({ ...card, id: 'after a question' })
  server.down = null
  await vi.advanceTimersByTimeAsync(60_000)
  expect(server.messages).toEqual(['card', 'question'])
})

it.each([
  ['the office was changed in another tab', { userId: 'anna', organizationId: 'elsewhere' }],
  ['another person signed in', { userId: 'bert', organizationId: 'office' }],
  ['nobody is signed in', 'nobody'],
  ['the server could not be asked', 'unknown'],
  ['the person has no office now', 'without-organization'],
])('takes nothing off the screen for a refusal that only means %s', async (_why, now) => {
  const chat = openChat()
  await chat._appendMessage(question)
  session.now = now
  for (const refusal of [new ApiRequestError('not here', 404), Object.assign(new Error('lost'), { name: 'ConversationRightsLostError' })]) {
    server.down = () => refusal
    await chat._appendMessage(answer)
    expect(gone).not.toHaveBeenCalled()
    expect(lock).not.toHaveBeenCalled()
    expect(noteNow()).toBe('waiting')
  }
  server.down = null
  session.now = anna
  await vi.advanceTimersByTimeAsync(120_000)
  expect(server.messages).toEqual(['question', 'answer'])
})

it('creates a temporary chat that never reached the server as a temporary one', async () => {
  server.down = () => new TypeError('Failed to fetch')
  await openChat(true)._appendMessage(question)
  reopenTheApp()
  server.down = null
  await savedAfterReopening()
  expect(server.created).toEqual([true])
  expect(server.messages).toEqual(['question'])
})

it('says nothing in a second tab about a write the first is just sending, and says it once that is refused', () => {
  void addUnsaved(id, { projectId: null, subjectDocumentId: null }, { kind: 'message', message: question }, { owner: anna, confirmed: false })
  const sending = localStorage.getItem(`chat-unsaved:${id}`)!
  reopenTheApp()
  const { result } = renderHook(() => useUnsavedNote(id))
  expect(result.current).toBeNull()

  const fromFirstTab = (value: string | null) =>
    act(() => {
      if (value) localStorage.setItem(`chat-unsaved:${id}`, value)
      else localStorage.removeItem(`chat-unsaved:${id}`)
      window.dispatchEvent(new StorageEvent('storage', { key: `chat-unsaved:${id}` }))
    })
  fromFirstTab(sending.replace('"refused":false', '"refused":true'))
  expect(result.current).toBe('waiting')
  fromFirstTab(null)
  expect(result.current).toBeNull()
  expect(unsavedChatIds()).toEqual([])
})

it('drops what a person may no longer write, and locks the chat', async () => {
  server.down = () => Object.assign(new Error('lost'), { name: 'ConversationRightsLostError' })
  await openChat()._appendMessage(question)
  expect(lock).toHaveBeenCalledWith(id)
  expect(unsavedChatIds()).toEqual([])
})

it('keeps a question the server does not have yet on screen when a newer answer arrives from it', async () => {
  server.down = () => new TypeError('Failed to fetch')
  await openChat()._appendMessage(question)
  const { messages } = mergeRemoteMessages([question], [answer], true)
  expect(messages.map((entry) => entry.id)).toEqual(['question', 'answer'])
})
