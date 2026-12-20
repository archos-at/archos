/**
 * @vitest-environment node
 */
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: vi.fn().mockResolvedValue({
    userId: 'user_1',
    organizationId: 'org_1',
    role: 'member',
    permissions: [],
  }),
}))
vi.mock('@/lib/personal-memory/service', () => ({
  listPersonalMemory: vi.fn(),
  listPersonalMemoryTopics: vi.fn(async () => []),
  personalListFilter: vi.fn(async (_owner: unknown, query: { sourceConversationId?: string; topic?: string }) => ({
    sourceConversationId: query.sourceConversationId,
    ...(query.topic === undefined ? {} : { topic: query.topic }),
  })),
  createPersonalMemoryItem: vi.fn(),
  clearPersonalMemory: vi.fn(),
}))
const acting = vi.hoisted(() => ({
  agent: false,
  turn: undefined as { conversationId: string; answerMessageId: string | null } | undefined,
}))
vi.mock('@/lib/agent-api/acting-session', () => ({
  actingReaderIsAgent: () => acting.agent,
  actingTurn: () => acting.turn,
}))
const temporary = vi.hoisted(() => ({ conversations: new Set<string>() }))
vi.mock('@/lib/conversations/temporary', async () => {
  const { TemporaryConversationError } = await import('@/lib/api/errors')
  return {
    requireConversationKeepsMemory: vi.fn(async (id: string | null | undefined) => {
      if (id && temporary.conversations.has(id)) throw new TemporaryConversationError()
    }),
  }
})

import { SessionRequiredError } from '@/lib/api/errors'
import { requireAuthorizedSession } from '@/lib/auth/require-auth'
import {
  clearPersonalMemory,
  createPersonalMemoryItem,
  listPersonalMemory,
} from '@/lib/personal-memory/service'
import { DELETE, GET, POST } from './route'

const OWNER = { organizationId: 'org_1', userId: 'user_1' }
const NOTE = { id: '11111111-1111-4111-8111-111111111111', kind: 'preference', content: 'Answers in short paragraphs.', pinned: false }
const context = { params: Promise.resolve({}) }

function post(body: unknown) {
  return POST(
    new Request('https://grid.test/api/user/memory', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
    context
  )
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('GET /api/user/memory', () => {
  it('lists one page of the caller’s own notes, keyed to the session and nothing else', async () => {
    vi.mocked(listPersonalMemory).mockResolvedValue({ items: [NOTE], nextCursor: null } as never)

    const response = await GET(new Request('https://grid.test/api/user/memory?userId=user_2'), context)

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ items: [NOTE], nextCursor: null, topics: [] })
    expect(listPersonalMemory).toHaveBeenCalledWith(OWNER, { limit: 50, offset: 0 }, { sourceConversationId: undefined })
  })

  it('narrows the list to the notes saved from one conversation, still the session’s person’s', async () => {
    vi.mocked(listPersonalMemory).mockResolvedValue({ items: [NOTE], nextCursor: null } as never)

    const response = await GET(
      new Request('https://grid.test/api/user/memory?sourceConversationId=s_1&limit=200&userId=user_2'),
      context
    )

    expect(response.status).toBe(200)
    expect(listPersonalMemory).toHaveBeenCalledWith(OWNER, { limit: 200, offset: 0 }, { sourceConversationId: 's_1' })
    expect((await GET(new Request(`https://grid.test/api/user/memory?sourceConversationId=${'x'.repeat(256)}`), context)).status).toBe(400)
  })

  it('pages by limit and the previous nextCursor, and refuses a cursor it did not hand out', async () => {
    vi.mocked(listPersonalMemory).mockResolvedValue({ items: [NOTE], nextCursor: '20' } as never)

    const response = await GET(new Request('https://grid.test/api/user/memory?limit=10&cursor=10'), context)

    expect((await response.json()).nextCursor).toBe('20')
    expect(listPersonalMemory).toHaveBeenCalledWith(OWNER, { limit: 10, offset: 10 }, { sourceConversationId: undefined })
    expect((await GET(new Request('https://grid.test/api/user/memory?cursor=abc'), context)).status).toBe(400)
    expect((await GET(new Request('https://grid.test/api/user/memory?limit=201'), context)).status).toBe(400)
  })

  it('is refused without a session (the route wrapper answers a missing session as 403)', async () => {
    vi.mocked(requireAuthorizedSession).mockRejectedValueOnce(new SessionRequiredError())

    const response = await GET(new Request('https://grid.test/api/user/memory'), context)

    expect(response.status).toBe(403)
    expect(listPersonalMemory).not.toHaveBeenCalled()
  })
})

describe('POST /api/user/memory', () => {
  it('keeps a note for the session’s person as the person’s own (provenance user), 201 with the item', async () => {
    vi.mocked(createPersonalMemoryItem).mockResolvedValue({ item: NOTE, created: true } as never)

    const response = await post({ kind: 'preference', content: '  Answers in short paragraphs.  ', pinned: true })

    expect(response.status).toBe(201)
    expect(await response.json()).toEqual({ item: NOTE, created: true })
    expect(createPersonalMemoryItem).toHaveBeenCalledWith(OWNER, {
      kind: 'preference',
      content: 'Answers in short paragraphs.',
      pinned: true,
      provenanceType: 'user',
    })
  })

  it('answers 200 with created: false when the caller already holds the note, never 201', async () => {
    vi.mocked(createPersonalMemoryItem).mockResolvedValue({ item: NOTE, created: false } as never)

    const response = await post({ kind: 'preference', content: 'answers in SHORT paragraphs' })

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ item: NOTE, created: false })
  })

  it('ignores an owner or a provenance the body tries to name', async () => {
    vi.mocked(createPersonalMemoryItem).mockResolvedValue({ item: NOTE, created: true } as never)

    await post({ kind: 'profile', content: 'x', userId: 'user_2', organizationId: 'org_2', provenanceType: 'agent' })

    expect(createPersonalMemoryItem).toHaveBeenCalledWith(OWNER, { kind: 'profile', content: 'x', provenanceType: 'user' })
  })
})

describe('POST /api/user/memory from the agent, acting as the person', () => {
  const ANSWER = '4f9c1d2e-3b4a-4c5d-8e6f-7a8b9c0d1e2f'

  beforeEach(() => {
    acting.agent = true
    acting.turn = { conversationId: 's_chat', answerMessageId: ANSWER }
    temporary.conversations.clear()
    vi.mocked(createPersonalMemoryItem).mockResolvedValue({ item: NOTE, created: true } as never)
  })

  it('keeps the agent’s note with the turn’s conversation and answer, never the body’s', async () => {
    const response = await post({ kind: 'preference', content: 'Answers in short paragraphs.', provenanceType: 'distillation' })

    expect(response.status).toBe(201)
    expect(createPersonalMemoryItem).toHaveBeenCalledWith(OWNER, {
      kind: 'preference',
      content: 'Answers in short paragraphs.',
      provenanceType: 'distillation',
      sourceConversationId: 's_chat',
      sourceMessageId: ANSWER,
    })
    expect((await post({ kind: 'preference', content: 'x', sourceMessageId: ANSWER })).status).toBe(400)
    expect((await post({ kind: 'preference', content: 'x', pinned: true })).status).toBe(400)
  })

  it('defaults the provenance to agent, and says when the person already held the note', async () => {
    vi.mocked(createPersonalMemoryItem).mockResolvedValue({ item: NOTE, created: false } as never)

    const response = await post({ kind: 'profile', content: 'Im Büro für Brandschutz zuständig.' })

    expect(response.status).toBe(200)
    expect((await response.json()).created).toBe(false)
    expect(createPersonalMemoryItem).toHaveBeenCalledWith(OWNER, expect.objectContaining({ provenanceType: 'agent' }))
  })

  it('keeps nothing from a temporary conversation (403 TEMPORARY_CONVERSATION)', async () => {
    temporary.conversations.add('s_chat')

    const response = await post({ kind: 'preference', content: 'Answers in short paragraphs.' })

    expect(response.status).toBe(403)
    expect((await response.json()).code).toBe('TEMPORARY_CONVERSATION')
    expect(createPersonalMemoryItem).not.toHaveBeenCalled()
  })

  afterAll(() => {
    acting.agent = false
    acting.turn = undefined
  })
})

describe('DELETE /api/user/memory', () => {
  const clear = (url = 'https://grid.test/api/user/memory') => DELETE(new Request(url, { method: 'DELETE' }), context)

  it('removes every note of the session’s person and answers how many went', async () => {
    vi.mocked(clearPersonalMemory).mockResolvedValue(3)

    const response = await clear()

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ removed: 3 })
    expect(clearPersonalMemory).toHaveBeenCalledWith(OWNER)
  })

  it('takes the owner from the session, never from the address', async () => {
    vi.mocked(clearPersonalMemory).mockResolvedValue(0)

    const response = await clear('https://grid.test/api/user/memory?userId=user_2&organizationId=org_2')

    expect(await response.json()).toEqual({ removed: 0 })
    expect(clearPersonalMemory).toHaveBeenCalledWith(OWNER)
  })

  it('is refused without a session and removes nothing', async () => {
    vi.mocked(requireAuthorizedSession).mockRejectedValueOnce(new SessionRequiredError())

    expect((await clear()).status).toBe(403)
    expect(clearPersonalMemory).not.toHaveBeenCalled()
  })
})
