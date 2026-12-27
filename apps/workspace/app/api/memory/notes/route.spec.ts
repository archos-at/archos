/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { makeMemoryItem } from '@/test-utils/db-fixtures'

vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: vi.fn().mockResolvedValue({
    userId: 'user_1',
    organizationId: 'org_1',
    role: 'member',
    permissions: [],
  }),
}))

const service = vi.hoisted(() => ({ addProjectMemoryItem: vi.fn(), createOrganizationMemoryItem: vi.fn() }))
vi.mock('@/lib/projects/service', () => service)
const personal = vi.hoisted(() => ({ createPersonalMemoryItem: vi.fn() }))
vi.mock('@/lib/personal-memory/service', () => personal)
const acting = vi.hoisted(() => ({ agent: true, turn: { conversationId: 'c_1', answerMessageId: 'm_1' } }))
vi.mock('@/lib/agent-api/acting-session', () => ({ actingReaderIsAgent: () => acting.agent, actingTurn: () => acting.turn }))
vi.mock('@/lib/conversations/temporary', () => ({ requireConversationKeepsMemory: vi.fn(async () => undefined) }))
const agentMemory = vi.hoisted(() => ({ addAgentProjectMemoryItem: vi.fn(), addAgentOrganizationMemoryItem: vi.fn() }))
vi.mock('@/lib/projects/agent-memory', async (original) => ({
  ...(await original<typeof import('@/lib/projects/agent-memory')>()),
  ...agentMemory,
}))

import { POST } from './route'

const PROJECT = '11111111-1111-4111-8111-111111111111'
const ctx = { params: Promise.resolve({}) }

function post(body: unknown) {
  return POST(
    new Request('https://grid.test/api/memory/notes', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
    ctx,
  )
}

describe('POST /api/memory/notes', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    acting.agent = true
    const written = { item: makeMemoryItem(), supersededId: null, created: true }
    agentMemory.addAgentProjectMemoryItem.mockResolvedValue(written)
    agentMemory.addAgentOrganizationMemoryItem.mockResolvedValue(written)
    personal.createPersonalMemoryItem.mockResolvedValue({ item: { id: 'n_1' }, created: false })
  })

  it('writes a project note through the project path, with the project it names and the agent’s fields', async () => {
    const response = await post({
      scope: 'project',
      projectId: PROJECT,
      kind: 'decision',
      content: 'Fenster in Holz-Alu.',
      restrictedCollections: ['proj_abc_r0123456789ab'],
    })

    expect(response.status).toBe(201)
    expect(agentMemory.addAgentProjectMemoryItem).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'user_1' }),
      PROJECT,
      expect.objectContaining({ kind: 'decision', content: 'Fenster in Holz-Alu.', restrictedCollections: ['proj_abc_r0123456789ab'] }),
    )
    expect(await response.json()).toMatchObject({ supersededId: null, created: true })
  })

  it('writes an organization note through the organization path', async () => {
    expect((await post({ scope: 'organization', kind: 'preference', content: 'Pläne in 1:50.' })).status).toBe(201)
    expect(agentMemory.addAgentOrganizationMemoryItem).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ kind: 'preference', content: 'Pläne in 1:50.' }),
    )
  })

  it('keeps a personal note with the turn it came from, and answers 200 when one already said it', async () => {
    const response = await post({ scope: 'personal', kind: 'profile', content: 'Zuständig für Brandschutz.' })

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ item: { id: 'n_1' }, created: false })
    expect(personal.createPersonalMemoryItem).toHaveBeenCalledWith(
      { organizationId: 'org_1', userId: 'user_1' },
      expect.objectContaining({ kind: 'profile', sourceConversationId: 'c_1', sourceMessageId: 'm_1', provenanceType: 'agent' }),
    )
  })

  it('writes a person’s note as theirs', async () => {
    acting.agent = false
    service.addProjectMemoryItem.mockResolvedValue(makeMemoryItem())

    expect((await post({ scope: 'project', projectId: PROJECT, kind: 'constraint', content: 'Max. 3 Geschoße.' })).status).toBe(201)
    expect(service.addProjectMemoryItem).toHaveBeenCalledWith(expect.anything(), PROJECT, expect.objectContaining({ kind: 'constraint' }))
  })

  it.each([
    [{ scope: 'project', kind: 'decision', content: 'Ohne Projekt.' }, 'projectId'],
    [{ scope: 'personal', kind: 'decision', content: 'Eine Entscheidung.' }, 'kind'],
    [{ scope: 'organization', kind: 'profile', content: 'Ein Profil.' }, 'kind'],
    [{ scope: 'personal', kind: 'preference', content: 'Kurz.', confidence: 'high' }, 'confidence'],
    [{ scope: 'organization', projectId: PROJECT, kind: 'decision', content: 'Mit Projekt.' }, 'projectId'],
    [{ scope: 'team', kind: 'decision', content: 'Unbekannt.' }, 'scope'],
  ])('refuses a note whose fields do not fit its scope (%o)', async (body, field) => {
    const response = await post(body)

    expect(response.status).toBe(400)
    expect(JSON.stringify(await response.json())).toContain(field)
    expect(agentMemory.addAgentProjectMemoryItem).not.toHaveBeenCalled()
    expect(agentMemory.addAgentOrganizationMemoryItem).not.toHaveBeenCalled()
    expect(personal.createPersonalMemoryItem).not.toHaveBeenCalled()
  })

  it('refuses a field only the scope’s own route would refuse, before writing', async () => {
    const response = await post({ scope: 'personal', kind: 'preference', content: 'Kurz.', salience: 0.5 })

    expect(response.status).toBe(400)
    expect(personal.createPersonalMemoryItem).not.toHaveBeenCalled()
  })
})
