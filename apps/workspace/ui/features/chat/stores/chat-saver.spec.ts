import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ApiRequestError } from '@/adapters/api/api-error'
import type { ChatMessage, ChatStore, Conversation } from '../types'
import { mergeRemoteMessages } from '../lib/remote-message-merge'
import { resetUnsaved, restoreUnsaved, unsavedChat, unsavedChatIds } from '../lib/unsaved-chats'

const anna = { userId: 'anna', organizationId: 'office' }
const session = vi.hoisted(() => ({ now: { userId: 'anna', organizationId: 'office' } as unknown }))
const server = vi.hoisted(() => ({ down: null as (() => Error) | null, chats: new Set<string>(), messages: [] as string[], log: [] as string[] }))

vi.mock('@/shared/session/who-is-signed-in', async (original) => ({
  ...(await original<object>()),
  pageOpenedBy: () => ({ userId: 'anna', organizationId: 'office' }),
  whoIsSignedIn: async () => session.now,
}))

vi.mock('../lib/conversations-client-access', () => {
  const taking = (what: string, act: () => void) => async () => {
    server.log.push(what)
    if (server.down) throw server.down()
    act()
    return {}
  }
  return {
    isRightsLost: (error: unknown) => error instanceof Error && error.name === 'ConversationRightsLostError',
    getConversationsClient: async () => ({
      create: (id: string) => taking('chat', () => server.chats.add(id))(),
      createMessage: (id: string, { id: messageId }: { id: string }) =>
        taking(messageId, () => {
          if (!server.chats.has(id)) throw new Error('no chat')
          if (!server.messages.includes(messageId)) server.messages.push(messageId)
        })(),
      updateMessageProvenance: (_id: string, messageId: string) => taking(`${messageId} provenance`, () => {})(),
    }),
  }
})

import { createConversationPersistenceSlice, forgetServerConversation } from './conversation-persistence'

const message = (id: string, role: 'user' | 'assistant', at: number): ChatMessage =>
  ({ id, role, content: id, timestamp: new Date(at), messageType: role === 'user' ? 'user' : 'agent_response' }) as ChatMessage

const question = message('question', 'user', 1_000)
const answer = message('answer', 'assistant', 2_000)
let id = ''
let chatNumber = 0
const lock = vi.fn()

function openChat() {
  const conversation = { id, userId: 'anna', projectId: 'p1', title: 'Raumhöhe', messages: [question, answer] } as unknown as Conversation
  const state = { currentConversation: conversation, conversations: [conversation], currentUserId: 'anna', _lockConversation: lock } as unknown as ChatStore
  Object.assign(state, createConversationPersistenceSlice(vi.fn(), () => state, undefined as never))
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
  Object.assign(server, { down: null, chats: new Set(), messages: [], log: [] })
  session.now = anna
  lock.mockClear()
})

afterEach(() => {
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
  const kept = localStorage.getItem(`chat-unsaved:${id}`)!
  resetUnsaved()
  localStorage.setItem(`chat-unsaved:${id}`, kept)

  server.down = null
  restoreUnsaved(anna)
  await openChat()._saveChat(id)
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

  const kept = localStorage.getItem(`chat-unsaved:${id}`)!
  resetUnsaved()
  localStorage.setItem(`chat-unsaved:${id}`, kept)
  restoreUnsaved(identity)
  expect(unsavedChatIds()).toEqual([])
})

it('lets one message the server will never take not hold back the rest', async () => {
  const chat = openChat()
  server.down = () => new ApiRequestError('too large', 413)
  await chat._appendMessage(question)
  server.down = null
  await chat._appendMessage(answer)
  expect(server.messages).toEqual(['answer'])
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
