/**
 * @vitest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { makeMemoryItem } from '@/test-utils/db-fixtures'

const turn = vi.hoisted(() => ({ current: undefined as { conversationId: string; answerMessageId: string | null } | undefined }))
vi.mock('@/lib/agent-api/acting-session', () => ({ actingTurn: () => turn.current }))
vi.mock('@/lib/authz/projects', () => ({ requireProjectAccess: vi.fn() }))
vi.mock('./service', () => ({ MEMORY_WRITE_PERMISSIONS: ['project:memory:write', 'project:edit'] }))
vi.mock('./memory-create', () => ({ createProjectMemoryItem: vi.fn(), createProjectMemoryItemForProject: vi.fn() }))
vi.mock('./memory-judge-audit', async (original) => ({
  ...(await original<typeof import('./memory-judge-audit')>()),
  recordMemoryJudgeVerdict: vi.fn(),
  recordRefusedMemoryJudgeVerdict: vi.fn(),
}))
vi.mock('./memory-topics', () => ({ resolveProjectTopicForWrite: vi.fn(async (_p: string, _o: string, raw: string) => `${raw}*`) }))
vi.mock('./office-memory-topics', () => ({
  withOfficeTopic: vi.fn(async (_o: string, input: { topic?: string | null }) =>
    input.topic === undefined ? input : { topic: `${input.topic}*` },
  ),
}))
const conversations = vi.hoisted(() => ({ crossProject: new Set<string>(), temporary: new Set<string>(), readers: [] as string[] }))
vi.mock('@/lib/conversations/cross-project-use', async () => {
  const { CrossProjectMemoryError } = await import('@/lib/api/errors')
  return {
    requireMayRememberFrom: vi.fn(async (id: string) => {
      if (conversations.crossProject.has(id)) throw new CrossProjectMemoryError('drew on another project')
    }),
  }
})
vi.mock('@/lib/conversations/temporary', async () => {
  const { TemporaryConversationError } = await import('@/lib/api/errors')
  return {
    requireConversationKeepsMemory: vi.fn(async (id: string) => {
      if (conversations.temporary.has(id)) throw new TemporaryConversationError()
    }),
  }
})
vi.mock('@/lib/db/tenant-context', () => ({
  withSystemReader: vi.fn(async (_org: string, reader: string, run: () => Promise<unknown>) => {
    conversations.readers.push(reader)
    return run()
  }),
}))

import { requireProjectAccess } from '@/lib/authz/projects'
import type { AuthorizedSession } from '@/lib/auth/types'
import { createProjectMemoryItem, createProjectMemoryItemForProject } from './memory-create'
import { recordMemoryJudgeVerdict, recordRefusedMemoryJudgeVerdict } from './memory-judge-audit'
import { addAgentOrganizationMemoryItem, addAgentProjectMemoryItem, agentOrganizationMemorySchema, agentProjectMemorySchema } from './agent-memory'

const SESSION = { userId: 'user_1', organizationId: 'org_1', permissions: [] } as unknown as AuthorizedSession
const PROJECT = '4f9c1d2e-3b4a-4c5d-8e6f-7a8b9c0d1e2f'
const NOTE = agentProjectMemorySchema.parse({ kind: 'derived_fact', content: 'The roof load is 2 kN/m2.' })
const OFFICE_NOTE = agentOrganizationMemorySchema.parse({ kind: 'preference', content: 'Dimensions in centimetres.' })
const JUDGE = { verdict: 'drawn' as const, judgedCollections: ['p_contracts_r0123456789ab'], drawnCollections: ['p_contracts_r0123456789ab'] }

beforeEach(() => {
  turn.current = { conversationId: 's_chat', answerMessageId: null }
  vi.mocked(createProjectMemoryItemForProject).mockResolvedValue(makeMemoryItem({ id: 'item-1', projectId: PROJECT }))
  vi.mocked(createProjectMemoryItem).mockResolvedValue(makeMemoryItem({ id: 'item-2', scope: 'organization', projectId: null }))
})

afterEach(() => {
  vi.clearAllMocks()
  vi.unstubAllEnvs()
  conversations.crossProject.clear()
  conversations.temporary.clear()
  conversations.readers.length = 0
})

describe('the agent’s project note', () => {
  it('needs the person’s project:memory:write, and is the agent’s note from the acting turn’s conversation', async () => {
    const written = await addAgentProjectMemoryItem(SESSION, PROJECT, NOTE)

    expect(requireProjectAccess).toHaveBeenCalledWith(SESSION, PROJECT, ['project:memory:write', 'project:edit'])
    expect(createProjectMemoryItemForProject).toHaveBeenCalledWith(
      PROJECT,
      { kind: 'derived_fact', content: 'The roof load is 2 kN/m2.', confidence: 'medium', provenanceType: 'agent', sourceConversationId: 's_chat' },
      expect.objectContaining({ supersedesContent: undefined }),
    )
    expect(written).toMatchObject({ item: { id: 'item-1' }, supersededId: null })
  })

  it('writes nothing for a person who may not write the project’s memory', async () => {
    vi.mocked(requireProjectAccess).mockRejectedValueOnce(new Error('forbidden'))

    await expect(addAgentProjectMemoryItem(SESSION, PROJECT, NOTE)).rejects.toThrow('forbidden')
    expect(createProjectMemoryItemForProject).not.toHaveBeenCalled()
  })

  it('refuses before anything is written when the conversation drew on another project, or is temporary', async () => {
    conversations.crossProject.add('s_chat')
    await expect(addAgentProjectMemoryItem(SESSION, PROJECT, NOTE)).rejects.toMatchObject({ code: 'CROSS_PROJECT_MEMORY' })
    conversations.crossProject.clear()
    conversations.temporary.add('s_chat')
    await expect(addAgentProjectMemoryItem(SESSION, PROJECT, NOTE)).rejects.toMatchObject({ code: 'TEMPORARY_CONVERSATION' })

    expect(conversations.readers).toEqual(['conversation-memory', 'conversation-memory'])
    expect(createProjectMemoryItemForProject).not.toHaveBeenCalled()
  })

  it('keeps a reflection’s provenance, salience, topic and restriction, and audits the judge with the item', async () => {
    const input = agentProjectMemorySchema.parse({
      ...NOTE,
      provenanceType: 'distillation',
      salience: 0.8,
      topic: 'Statik',
      restrictedCollections: ['p_contracts_r0123456789ab'],
      restrictionJudge: JUDGE,
    })
    const item = makeMemoryItem({ id: 'item-1' })
    vi.mocked(createProjectMemoryItemForProject).mockResolvedValue(item)

    await addAgentProjectMemoryItem(SESSION, PROJECT, input)

    expect(createProjectMemoryItemForProject).toHaveBeenCalledWith(
      PROJECT,
      expect.objectContaining({
        provenanceType: 'distillation',
        salience: 0.8,
        topic: 'Statik*',
        restrictedCollections: ['p_contracts_r0123456789ab'],
        restrictionJudge: 'drawn',
      }),
      expect.anything(),
    )
    expect(recordMemoryJudgeVerdict).toHaveBeenCalledWith(item, JUDGE)
  })

  it('says which note it retired and whether it created a row or refreshed one already held', async () => {
    const at = new Date('2026-11-11T09:00:00Z')
    vi.mocked(createProjectMemoryItemForProject).mockImplementationOnce(async (_p, _v, options) => {
      options?.onSuperseded?.('item-old')
      return makeMemoryItem({ id: 'item-1', createdAt: at, updatedAt: at })
    })
    const retiring = await addAgentProjectMemoryItem(SESSION, PROJECT, { ...NOTE, supersedesContent: 'The roof load is 1 kN/m2.' })
    expect(retiring).toMatchObject({ supersededId: 'item-old', created: true })

    vi.mocked(createProjectMemoryItemForProject).mockResolvedValueOnce(
      makeMemoryItem({ id: 'item-1', createdAt: at, updatedAt: new Date('2026-11-12T09:00:00Z') }),
    )
    expect(await addAgentProjectMemoryItem(SESSION, PROJECT, NOTE)).toMatchObject({ supersededId: null, created: false })
  })

  it('takes no conversation from the body: a write with none skips the conversation checks', async () => {
    turn.current = undefined

    await addAgentProjectMemoryItem(SESSION, PROJECT, NOTE)

    expect(conversations.readers).toEqual([])
    expect(createProjectMemoryItemForProject).toHaveBeenCalledWith(PROJECT, expect.objectContaining({ sourceConversationId: null }), expect.anything())
    expect(agentProjectMemorySchema.safeParse({ ...NOTE, sourceConversationId: 's_other' }).success).toBe(false)
  })
})

describe('the agent’s organization note', () => {
  it('is refused with 403 ORG_MEMORY_DISABLED unless the deployment allows it, auditing the judge it was given', async () => {
    const refused = addAgentOrganizationMemoryItem(SESSION, { ...OFFICE_NOTE, restrictionJudge: { ...JUDGE, verdict: 'none', drawnCollections: [] } })

    await expect(refused).rejects.toMatchObject({ status: 403, code: 'ORG_MEMORY_DISABLED' })
    expect(recordRefusedMemoryJudgeVerdict).toHaveBeenCalledWith(
      { organizationId: 'org_1', provenanceType: 'agent', sourceConversationId: 's_chat' },
      expect.objectContaining({ verdict: 'none' }),
    )
    expect(createProjectMemoryItem).not.toHaveBeenCalled()
  })

  it('writes into the session’s organization when allowed, after the conversation checks', async () => {
    vi.stubEnv('ALLOW_AGENT_ORG_MEMORY', 'true')

    const written = await addAgentOrganizationMemoryItem(SESSION, { ...OFFICE_NOTE, topic: 'Maße' })

    expect(conversations.readers).toEqual(['conversation-memory'])
    expect(createProjectMemoryItem).toHaveBeenCalledWith(
      expect.objectContaining({ scope: 'organization', projectId: null, organizationId: 'org_1', provenanceType: 'agent', sourceConversationId: 's_chat', topic: 'Maße*' }),
      expect.anything(),
    )
    expect(written.item.id).toBe('item-2')
  })

  it('takes no restricted folders: restricted memory is project memory', () => {
    expect(agentOrganizationMemorySchema.safeParse({ ...OFFICE_NOTE, restrictedCollections: ['p_contracts_r0123456789ab'] }).success).toBe(false)
  })
})
