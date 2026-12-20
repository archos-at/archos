/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: vi.fn().mockResolvedValue({
    userId: 'user_1',
    organizationId: 'org_1',
    role: 'member',
    permissions: [],
  }),
}))
vi.mock('@/lib/projects/memory-service', () => ({ listOrganizationMemory: vi.fn() }))
vi.mock('@/lib/projects/service', () => ({ createOrganizationMemoryItem: vi.fn() }))
const acting = vi.hoisted(() => ({ agent: false }))
vi.mock('@/lib/agent-api/acting-session', () => ({ actingReaderIsAgent: () => acting.agent }))
const agentMemory = vi.hoisted(() => ({ addAgentOrganizationMemoryItem: vi.fn() }))
vi.mock('@/lib/projects/agent-memory', async (original) => ({
  ...(await original<typeof import('@/lib/projects/agent-memory')>()),
  ...agentMemory,
}))
vi.mock('@/lib/projects/office-memory-topics', () => ({
  officeTopicsOf: vi.fn(async (): Promise<MemoryTopicCount[]> => []),
  withOfficeTopic: vi.fn(async (_organizationId: string, input: unknown) => input),
}))

import { makeMemoryItem } from '@/test-utils/db-fixtures'
import type { MemoryTopicCount } from '@/lib/memory-topics/topic'
import { listOrganizationMemory } from '@/lib/projects/memory-service'
import { officeTopicsOf } from '@/lib/projects/office-memory-topics'
import { createOrganizationMemoryItem } from '@/lib/projects/service'
import { GET, POST } from './route'

const context = { params: Promise.resolve({}) }

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(listOrganizationMemory).mockResolvedValue([])
  vi.mocked(officeTopicsOf).mockResolvedValue([])
})

describe('GET /api/organization/memory', () => {
  it('narrows to the notes written from one conversation: what an answer’s chip may offer to take back', async () => {
    const response = await GET(new Request('https://grid.test/api/organization/memory?conversationId=s_1&limit=200'), context)

    expect(response.status).toBe(200)
    expect(listOrganizationMemory).toHaveBeenCalledWith('org_1', {
      includeArchived: false,
      sourceConversationId: 's_1',
      page: { limit: 200, offset: 0 },
    })
  })

  it('lists the whole shelf without one', async () => {
    await GET(new Request('https://grid.test/api/organization/memory'), context)

    expect(listOrganizationMemory).toHaveBeenCalledWith('org_1', expect.objectContaining({ sourceConversationId: undefined }))
  })

  it('filters to one topic after the shelf is read, and pages the topic’s notes, not the shelf', async () => {
    vi.mocked(listOrganizationMemory).mockResolvedValue([
      makeMemoryItem({ id: 'a', topic: 'Brandschutz' }),
      makeMemoryItem({ id: 'b', topic: null }),
      makeMemoryItem({ id: 'c', topic: 'Brandschutz' }),
    ])

    const onTopic = await GET(new Request('https://grid.test/api/organization/memory?topic=brandschutz&limit=1'), context)

    expect(listOrganizationMemory).toHaveBeenLastCalledWith('org_1', { includeArchived: false, sourceConversationId: undefined, page: undefined })
    expect(await onTopic.json()).toMatchObject({ items: [{ id: 'a' }], nextCursor: '1' })

    const noTopic = await GET(new Request('https://grid.test/api/organization/memory?topic='), context)
    expect(await noTopic.json()).toMatchObject({ items: [{ id: 'b' }], nextCursor: null })
  })

  it('answers the office topics over the whole shelf, not the page', async () => {
    vi.mocked(officeTopicsOf).mockResolvedValue([{ name: 'Brandschutz', count: 3 }])

    const response = await GET(new Request('https://grid.test/api/organization/memory?limit=1'), context)

    expect(await response.json()).toMatchObject({ topics: [{ name: 'Brandschutz', count: 3 }] })
    expect(officeTopicsOf).toHaveBeenCalledWith('org_1')
  })
})

describe('POST /api/organization/memory from the agent', () => {
  const write = (body: unknown) =>
    POST(
      new Request('https://grid.test/api/organization/memory', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
      context
    )

  beforeEach(() => {
    acting.agent = true
    agentMemory.addAgentOrganizationMemoryItem.mockResolvedValue({ item: makeMemoryItem({ id: 'org-item' }), supersededId: null, created: true })
  })

  it('writes the agent’s note through the agent’s gate and answers its outcome', async () => {
    const res = await write({ kind: 'preference', content: 'Dimensions in centimetres.', supersedesContent: 'Dimensions in metres.' })

    expect(res.status).toBe(201)
    expect(await res.json()).toMatchObject({ item: { id: 'org-item' }, supersededId: null, created: true })
    expect(agentMemory.addAgentOrganizationMemoryItem).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 'org_1' }),
      expect.objectContaining({ supersedesContent: 'Dimensions in metres.', provenanceType: 'agent' })
    )
    expect(createOrganizationMemoryItem).not.toHaveBeenCalled()
  })

  it('answers the gate’s refusal as it is, when the deployment keeps the agent out of organization memory', async () => {
    const { OrgMemoryDisabledError } = await import('@/lib/api/errors')
    agentMemory.addAgentOrganizationMemoryItem.mockRejectedValue(new OrgMemoryDisabledError())

    const res = await write({ kind: 'preference', content: 'Dimensions in centimetres.' })

    expect(res.status).toBe(403)
    expect((await res.json()).code).toBe('ORG_MEMORY_DISABLED')
  })
})
