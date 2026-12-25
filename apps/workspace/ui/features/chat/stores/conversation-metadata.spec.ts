import { beforeEach, describe, expect, test, vi } from 'vitest'
import { useChatStore } from '../store'
import type { ChatMessage, Conversation } from '../types'

const client = vi.hoisted(() => ({ generateTitle: vi.fn(), updateTitle: vi.fn().mockResolvedValue(undefined) }))
vi.mock('@/adapters/api/conversations-client', () => ({ conversationsClient: client }))

const message = (messageType: ChatMessage['messageType'], content: string): ChatMessage => ({
  id: content,
  role: messageType === 'user' ? 'user' : 'assistant',
  content,
  timestamp: new Date(),
  messageType,
})
const nameAfter = async (id: string, messages: ChatMessage[], over: Partial<Conversation> = {}): Promise<string> => {
  const now = new Date()
  const conversation: Conversation = { id, userId: 'u1', projectId: null, title: '', messages, createdAt: now, updatedAt: now, ...over }
  useChatStore.setState({ currentUserId: 'u1', conversations: [conversation], currentConversation: conversation })
  useChatStore.getState().maybeGenerateConversationName(id)
  await vi.waitFor(() => expect(client.generateTitle.mock.results.every((result) => result.type === 'return')).toBe(true))
  await new Promise((resolve) => setTimeout(resolve))
  return useChatStore.getState().conversations[0]!.title
}

beforeEach(() => client.generateTitle.mockReset().mockResolvedValue({ title: 'Stellplätze Garage', tags: [] }))

describe('a chat gets its name from its opening', () => {
  test('from the first question and its answer', async () => {
    expect(await nameAfter('plain', [message('user', 'Wie viele Stellplätze?'), message('agent_response', 'Zwölf.')])).toBe('Stellplätze Garage')
    expect(client.generateTitle.mock.calls[0]![1]).toEqual([
      { role: 'user', content: 'Wie viele Stellplätze?' },
      { role: 'assistant', content: 'Zwölf.' },
    ])
  })

  test('also when something was asked back before the first answer, with what was said in between', async () => {
    const opening = [
      message('user', 'Wie viele Stellplätze?'),
      message('status', 'Sucht nach'),
      message('prompt', 'Für welches Projekt?'),
      message('user', 'Seestadt'),
      message('agent_response', 'Zwölf.'),
    ]
    expect(await nameAfter('asked-back', [...opening, message('user', 'Und Fahrräder?'), message('agent_response', 'Dreißig.')])).toBe('Stellplätze Garage')
    expect(client.generateTitle.mock.calls[0]![1]).toEqual([
      { role: 'user', content: 'Wie viele Stellplätze?' },
      { role: 'assistant', content: 'Für welches Projekt?' },
      { role: 'user', content: 'Seestadt' },
      { role: 'assistant', content: 'Zwölf.' },
    ])
  })

  test('not before there is an answer, and never over a name the person gave', async () => {
    expect(await nameAfter('unanswered', [message('user', 'Wie viele Stellplätze?')], { title: 'Wie viele Stellplätze?' })).toBe('Wie viele Stellplätze?')
    expect(await nameAfter('renamed', [message('user', 'Wie viele Stellplätze?'), message('agent_response', 'Zwölf.')], { title: 'Garage' })).toBe('Garage')
    expect(client.generateTitle).not.toHaveBeenCalled()
  })
})
