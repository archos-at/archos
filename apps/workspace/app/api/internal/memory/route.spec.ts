/**
 * @vitest-environment node
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: vi.fn(),
}))

vi.mock('@/lib/projects/memory-service', () => ({
  createProjectMemoryItem: vi.fn(),
  createProjectMemoryItemForProject: vi.fn(),
  organizationExists: vi.fn(),
}))

vi.mock('@/lib/projects/memory-judge-audit', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/projects/memory-judge-audit')>()),
  recordMemoryJudgeVerdict: vi.fn().mockResolvedValue(undefined),
  recordRefusedMemoryJudgeVerdict: vi.fn().mockResolvedValue(undefined),
}))

const crossProject = vi.hoisted(() => ({ recorded: new Map<string, string[]>() }))
vi.mock('@/lib/db', () => ({ getDb: () => ({}) }))
vi.mock('@/lib/conversations/restricted-use-repository', () => ({
  listRestrictingSourceProjects: vi.fn(async (_db: unknown, _org: string, id: string) => crossProject.recorded.get(id) ?? []),
}))
vi.mock('@/lib/conversations/restricted-use', () => ({
  recordedForeignRestrictedFolders: vi.fn(async () => new Map()),
}))
const temporary = vi.hoisted(() => ({ conversations: new Set<string>(), scopes: [] as unknown[] }))
vi.mock('@/lib/conversations/temporary-repository', () => ({
  readConversationTemporary: vi.fn(async (id: string, org: string) => {
    const { getTenantContext } = await import('@/lib/db/tenant-context')
    temporary.scopes.push(getTenantContext())
    return temporary.conversations.has(`${org}/${id}`) ? true : null
  }),
}))
vi.mock('@/lib/conversations/repository', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/conversations/repository')>()),
  personalConversationHidden: vi.fn(async () => false),
}))
vi.mock('@/lib/projects/repository', () => ({
  findProjectTenancy: vi.fn(async () => ({ organizationId: 'org_1', deletedAt: null })),
}))

import {
  createProjectMemoryItem,
  createProjectMemoryItemForProject,
  organizationExists,
} from '@/lib/projects/memory-service'
import { recordMemoryJudgeVerdict, recordRefusedMemoryJudgeVerdict } from '@/lib/projects/memory-judge-audit'
import { findProjectTenancy } from '@/lib/projects/repository'
import { POST } from './route'
import { makeMemoryItem } from '@/test-utils/db-fixtures'
import { buildRequestContextEnvelopeHeaders, type RequestContextInput } from '@/lib/request-context'

const DEV_DEFAULT_TOKEN = 'grid-internal-dev-token'
const REAL_TOKEN = 'a-real-secret-token'
const PROJECT_ID = '4f9c1d2e-3b4a-4c5d-8e6f-7a8b9c0d1e2f'

const signedHeaders = (envelope: RequestContextInput) =>
  buildRequestContextEnvelopeHeaders(
    { organizationId: 'org_1', userId: 'user_1', projectId: PROJECT_ID, issuedAt: Date.now(), contextTransport: 'bff', ...envelope },
    REAL_TOKEN
  )

const makeRequest = (body: unknown, token?: string, envelope: RequestContextInput | null = {}) =>
  new Request('https://example.test/api/internal/memory', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token ? { 'x-internal-token': token } : {}),
      ...(envelope ? signedHeaders(envelope) : {}),
    },
    body: JSON.stringify(body),
  })

const validProjectPayload = {
  scope: 'project',
  projectId: PROJECT_ID,
  kind: 'derived_fact',
  content: 'The roof load is 2 kN/m2.',
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.clearAllMocks()
  crossProject.recorded.clear()
  temporary.conversations.clear()
  temporary.scopes.length = 0
})

describe('POST /api/internal/memory — a conversation that drew on another project (ADR-0094)', () => {
  it('refuses with a typed 409 before anything is written, for project and organization scope', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)
    vi.stubEnv('ALLOW_AGENT_ORG_MEMORY', 'true')
    crossProject.recorded.set('s_cross', ['project_other'])
    vi.mocked(organizationExists).mockResolvedValue(true)

    const project = await POST(makeRequest({ ...validProjectPayload, sourceConversationId: 's_cross' }, REAL_TOKEN))
    const organization = await POST(
      makeRequest(
        { scope: 'organization', organizationId: 'org_1', kind: 'derived_fact', content: 'x', sourceConversationId: 's_cross' },
        REAL_TOKEN
      )
    )

    expect(project.status).toBe(409)
    expect((await project.json()).code).toBe('CROSS_PROJECT_MEMORY')
    expect(organization.status).toBe(409)
    expect(createProjectMemoryItemForProject).not.toHaveBeenCalled()
    expect(createProjectMemoryItem).not.toHaveBeenCalled()
  })

  it('writes from a conversation that drew on no other project, as before', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)
    crossProject.recorded.set('s_cross', ['project_other'])
    vi.mocked(createProjectMemoryItemForProject).mockResolvedValue(makeMemoryItem())

    const response = await POST(makeRequest({ ...validProjectPayload, sourceConversationId: 's_plain' }, REAL_TOKEN))

    expect(response.status).toBe(201)
  })
})

describe('POST /api/internal/memory — a temporary conversation keeps nothing (ADR-0180)', () => {
  it('refuses with 403 TEMPORARY_CONVERSATION before anything is written, for project and organization scope', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)
    vi.stubEnv('ALLOW_AGENT_ORG_MEMORY', 'true')
    temporary.conversations.add('org_1/s_temporary')
    vi.mocked(organizationExists).mockResolvedValue(true)

    const project = await POST(makeRequest({ ...validProjectPayload, sourceConversationId: 's_temporary' }, REAL_TOKEN))
    const organization = await POST(
      makeRequest(
        { scope: 'organization', organizationId: 'org_1', kind: 'derived_fact', content: 'x', sourceConversationId: 's_temporary' },
        REAL_TOKEN
      )
    )

    expect(project.status).toBe(403)
    const body = await project.json()
    expect(body.code).toBe('TEMPORARY_CONVERSATION')
    expect(body.error).toBe('This conversation is temporary: nothing from it is kept in memory')
    expect(organization.status).toBe(403)
    expect((await organization.json()).code).toBe('TEMPORARY_CONVERSATION')
    expect(temporary.scopes).toEqual([
      { kind: 'tenant', organizationId: 'org_1', userId: null, systemReader: 'conversation-memory' },
      { kind: 'tenant', organizationId: 'org_1', userId: null, systemReader: 'conversation-memory' },
    ])
    expect(createProjectMemoryItemForProject).not.toHaveBeenCalled()
    expect(createProjectMemoryItem).not.toHaveBeenCalled()
    expect(recordMemoryJudgeVerdict).not.toHaveBeenCalled()
  })

  it('writes from a conversation that is not temporary, from one whose row does not exist yet, and from none', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)
    temporary.conversations.add('org_1/s_temporary')
    vi.mocked(createProjectMemoryItemForProject).mockResolvedValue(makeMemoryItem())

    const kept = await POST(makeRequest({ ...validProjectPayload, sourceConversationId: 's_not_created_yet' }, REAL_TOKEN))
    const unnamed = await POST(makeRequest(validProjectPayload, REAL_TOKEN))

    expect(kept.status).toBe(201)
    expect(unnamed.status).toBe(201)
  })

  it('judges the flag inside the writing organization: another organization’s temporary conversation refuses nothing here', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)
    temporary.conversations.add('org_other/s_temporary')
    vi.mocked(createProjectMemoryItemForProject).mockResolvedValue(makeMemoryItem())

    const response = await POST(makeRequest({ ...validProjectPayload, sourceConversationId: 's_temporary' }, REAL_TOKEN))

    expect(response.status).toBe(201)
  })
})

describe('POST /api/internal/memory', () => {
  it('returns 503 when the internal token is not configured', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', '')

    const response = await POST(makeRequest(validProjectPayload, REAL_TOKEN))

    expect(response.status).toBe(503)
    expect(createProjectMemoryItemForProject).not.toHaveBeenCalled()
  })

  it('returns 403 for a wrong token', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)

    const response = await POST(makeRequest(validProjectPayload, 'wrong-token'))

    expect(response.status).toBe(403)
    expect(createProjectMemoryItemForProject).not.toHaveBeenCalled()
  })

  it('returns 403 when the token header is missing', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)

    const response = await POST(makeRequest(validProjectPayload))

    expect(response.status).toBe(403)
  })

  it('refuses the well-known dev default token outside dev environments (503)', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', DEV_DEFAULT_TOKEN)
    vi.stubEnv('APP_ENV', 'production')
    vi.stubEnv('NODE_ENV', 'production')

    const response = await POST(makeRequest(validProjectPayload, DEV_DEFAULT_TOKEN))

    expect(response.status).toBe(503)
    expect(createProjectMemoryItemForProject).not.toHaveBeenCalled()
  })

  it('creates a project-scoped item with a valid token (201)', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)
    vi.mocked(createProjectMemoryItemForProject).mockResolvedValue(
      makeMemoryItem({ id: 'item-1', projectId: PROJECT_ID })
    )

    const response = await POST(makeRequest(validProjectPayload, REAL_TOKEN))

    expect(response.status).toBe(201)
    const body = await response.json()
    expect(body.item).toMatchObject({ id: 'item-1' })
    expect(createProjectMemoryItemForProject).toHaveBeenCalledWith(
      PROJECT_ID,
      expect.objectContaining({
        kind: 'derived_fact',
        content: 'The roof load is 2 kN/m2.',
        provenanceType: 'agent',
      }),
      expect.objectContaining({ supersedesContent: undefined })
    )
  })

  it('says whether the write created a row or refreshed a note that was already held', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)
    const written = new Date('2026-11-11T09:00:00Z')
    vi.mocked(createProjectMemoryItemForProject).mockResolvedValueOnce(
      makeMemoryItem({ id: 'item-new', projectId: PROJECT_ID, createdAt: written, updatedAt: written })
    )
    const created = await (await POST(makeRequest(validProjectPayload, REAL_TOKEN))).json()
    expect(created.created).toBe(true)

    vi.mocked(createProjectMemoryItemForProject).mockResolvedValueOnce(
      makeMemoryItem({ id: 'item-old', projectId: PROJECT_ID, createdAt: written, updatedAt: new Date('2026-11-12T09:00:00Z') })
    )
    const refreshed = await (await POST(makeRequest(validProjectPayload, REAL_TOKEN))).json()
    expect(refreshed).toMatchObject({ item: { id: 'item-old' }, created: false })
  })

  it('reports no retirement when the write refreshed a row that was already a correction', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)
    vi.mocked(createProjectMemoryItemForProject).mockResolvedValue(
      makeMemoryItem({ id: 'item-existing', supersedesId: 'retired-last-week' })
    )

    const response = await POST(
      makeRequest(
        { ...validProjectPayload, supersedesContent: 'OIB-RL 2.1 is not applicable here' },
        REAL_TOKEN
      )
    )

    expect(response.status).toBe(201)
    expect((await response.json()).supersededId).toBeNull()
  })

  it('denies agent org-scoped writes by default (403), before touching the DB', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)

    const response = await POST(
      makeRequest(
        {
          scope: 'organization',
          organizationId: 'org_1',
          kind: 'preference',
          content: 'Prefer metric units.',
        },
        REAL_TOKEN
      )
    )

    expect(response.status).toBe(403)
    const body = await response.json()
    expect(body.code).toBe('ORG_MEMORY_DISABLED')
    expect(organizationExists).not.toHaveBeenCalled()
    expect(createProjectMemoryItem).not.toHaveBeenCalled()
  })

  it('rejects org-scoped writes for an unknown organization (404) when org writes are enabled', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)
    vi.stubEnv('ALLOW_AGENT_ORG_MEMORY', 'true')
    vi.mocked(organizationExists).mockResolvedValue(false)

    const response = await POST(
      makeRequest(
        {
          scope: 'organization',
          organizationId: 'org-unknown',
          kind: 'preference',
          content: 'Prefer metric units.',
        },
        REAL_TOKEN,
        { organizationId: 'org-unknown', projectId: null }
      )
    )

    expect(response.status).toBe(404)
    const body = await response.json()
    expect(body.error).toBe('Unknown organization')
    expect(createProjectMemoryItem).not.toHaveBeenCalled()
  })

  it('accepts org-scoped writes for a known organization when explicitly enabled (201)', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)
    vi.stubEnv('ALLOW_AGENT_ORG_MEMORY', 'true')
    vi.mocked(organizationExists).mockResolvedValue(true)
    vi.mocked(createProjectMemoryItem).mockResolvedValue(
      makeMemoryItem({ id: 'item-2', scope: 'organization', projectId: null })
    )

    const response = await POST(
      makeRequest(
        {
          scope: 'organization',
          organizationId: 'org_1',
          kind: 'preference',
          content: 'Prefer metric units.',
        },
        REAL_TOKEN
      )
    )

    expect(response.status).toBe(201)
    expect(organizationExists).toHaveBeenCalledWith('org_1')
    expect(createProjectMemoryItem).toHaveBeenCalledWith(
      expect.objectContaining({ scope: 'organization', organizationId: 'org_1', projectId: null }),
      expect.objectContaining({ supersedesContent: undefined })
    )
  })
})

describe('restricted memory', () => {
  const RESTRICTED = 'proj_4f9c1d2e3b4a4c5d8e6f7a8b9c0d1e2f_r0123456789ab'

  it('passes the restriction through to the project write', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)
    vi.mocked(createProjectMemoryItemForProject).mockResolvedValue(
      makeMemoryItem({ id: 'item-r', restrictedFolderIds: ['22222222-aaaa-4bbb-8ccc-000000000002'] })
    )

    const response = await POST(
      makeRequest({ ...validProjectPayload, restrictedCollections: [RESTRICTED] }, REAL_TOKEN)
    )

    expect(response.status).toBe(201)
    expect(createProjectMemoryItemForProject).toHaveBeenCalledWith(
      PROJECT_ID,
      expect.objectContaining({ restrictedCollections: [RESTRICTED] }),
      expect.anything()
    )
  })

  it("audits the judge's verdict with the item it was about (AI Act)", async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)
    const item = makeMemoryItem({ id: 'item-open' })
    vi.mocked(createProjectMemoryItemForProject).mockResolvedValue(item)
    const restrictionJudge = { verdict: 'none', judgedCollections: [RESTRICTED], drawnCollections: [] }

    const response = await POST(makeRequest({ ...validProjectPayload, restrictionJudge }, REAL_TOKEN))

    expect(response.status).toBe(201)
    expect(recordMemoryJudgeVerdict).toHaveBeenCalledWith(item, restrictionJudge)
  })

  it('hands the judge\'s verdict to the write, so a restricted note can say a model helped decide', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)
    vi.mocked(createProjectMemoryItemForProject).mockResolvedValue(makeMemoryItem())
    const restrictionJudge = { verdict: 'drawn', judgedCollections: [RESTRICTED], drawnCollections: [RESTRICTED] }

    await POST(
      makeRequest({ ...validProjectPayload, restrictedCollections: [RESTRICTED], restrictionJudge }, REAL_TOKEN)
    )

    const values = vi.mocked(createProjectMemoryItemForProject).mock.calls[0][1]
    expect(values).toMatchObject({ restrictedCollections: [RESTRICTED], restrictionJudge: 'drawn' })
  })

  it("audits the judge's verdict on an organization write the deployment refused", async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)
    vi.mocked(organizationExists).mockResolvedValue(true)
    const restrictionJudge = { verdict: 'none', judgedCollections: [RESTRICTED], drawnCollections: [] }

    const response = await POST(
      makeRequest(
        {
          scope: 'organization',
          organizationId: 'org_1',
          kind: 'preference',
          content: 'Honorare immer netto angeben.',
          sourceConversationId: 'conv-1',
          restrictionJudge,
        },
        REAL_TOKEN
      )
    )

    expect(response.status).toBe(403)
    expect(recordRefusedMemoryJudgeVerdict).toHaveBeenCalledWith(
      { organizationId: 'org_1', provenanceType: 'agent', sourceConversationId: 'conv-1' },
      restrictionJudge
    )
    expect(createProjectMemoryItem).not.toHaveBeenCalled()
  })

  it('audits no refused verdict into an organization this deployment does not know', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)
    vi.mocked(organizationExists).mockResolvedValue(false)
    const restrictionJudge = { verdict: 'none', judgedCollections: [RESTRICTED], drawnCollections: [] }

    const response = await POST(
      makeRequest(
        { scope: 'organization', organizationId: 'org-x', kind: 'preference', content: 'x', restrictionJudge },
        REAL_TOKEN,
        { organizationId: 'org-x', projectId: null }
      )
    )

    expect(response.status).toBe(403)
    expect(recordRefusedMemoryJudgeVerdict).not.toHaveBeenCalled()
  })

  it('audits nothing when no judge was asked', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)
    vi.mocked(createProjectMemoryItemForProject).mockResolvedValue(makeMemoryItem())

    await POST(makeRequest(validProjectPayload, REAL_TOKEN))

    expect(recordMemoryJudgeVerdict).not.toHaveBeenCalled()
  })

  it('writes open memory when no restriction is named', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)
    vi.mocked(createProjectMemoryItemForProject).mockResolvedValue(makeMemoryItem())

    await POST(makeRequest(validProjectPayload, REAL_TOKEN))

    const values = vi.mocked(createProjectMemoryItemForProject).mock.calls[0][1]
    expect(values).not.toHaveProperty('restrictedCollections')
    expect(values).not.toHaveProperty('restrictionJudge')
  })

  it('refuses restricted organization memory (400) — it reaches every project', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)
    vi.stubEnv('ALLOW_AGENT_ORG_MEMORY', 'true')

    const response = await POST(
      makeRequest(
        {
          scope: 'organization',
          organizationId: 'org_1',
          kind: 'decision',
          content: 'x',
          restrictedCollections: [RESTRICTED],
        },
        REAL_TOKEN
      )
    )

    expect(response.status).toBe(400)
    expect(createProjectMemoryItem).not.toHaveBeenCalled()
    expect(organizationExists).not.toHaveBeenCalled()
  })

  it.each([
    ['an empty list', []],
    ['an open collection name', ['proj_4f9c1d2e3b4a4c5d8e6f7a8b9c0d1e2f']],
    ['more than twenty', Array.from({ length: 21 }, (_, i) => `proj_x_r${String(i).padStart(12, '0')}`)],
  ])('rejects %s (400)', async (_label, restrictedCollections) => {
    vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)

    const response = await POST(makeRequest({ ...validProjectPayload, restrictedCollections }, REAL_TOKEN))

    expect(response.status).toBe(400)
    expect(createProjectMemoryItemForProject).not.toHaveBeenCalled()
  })
})

describe('POST /api/internal/memory — the signed request context names the office', () => {
  it('refuses a write without a verified envelope (401), whatever the body names', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)

    const unsigned = await POST(makeRequest(validProjectPayload, REAL_TOKEN, null))
    const forged = await POST(
      new Request('https://example.test/api/internal/memory', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-internal-token': REAL_TOKEN,
          ...buildRequestContextEnvelopeHeaders({ organizationId: 'org_1', userId: 'user_1', issuedAt: Date.now() }, 'another-secret'),
        },
        body: JSON.stringify(validProjectPayload),
      })
    )

    expect(unsigned.status).toBe(401)
    expect(forged.status).toBe(401)
    expect(createProjectMemoryItemForProject).not.toHaveBeenCalled()
  })

  it("refuses another office's organization, project or conversation (400) before anything is written", async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)
    vi.stubEnv('ALLOW_AGENT_ORG_MEMORY', 'true')
    vi.mocked(organizationExists).mockResolvedValue(true)

    const organization = await POST(
      makeRequest({ scope: 'organization', organizationId: 'org_other', kind: 'preference', content: 'x' }, REAL_TOKEN)
    )
    const project = await POST(
      makeRequest({ ...validProjectPayload, projectId: '5f9c1d2e-3b4a-4c5d-8e6f-7a8b9c0d1e2f' }, REAL_TOKEN)
    )
    const conversation = await POST(
      makeRequest({ ...validProjectPayload, sourceConversationId: 's_other' }, REAL_TOKEN, { conversationId: 's_mine' })
    )

    expect([organization.status, project.status, conversation.status]).toEqual([400, 400, 400])
    expect(createProjectMemoryItemForProject).not.toHaveBeenCalled()
    expect(createProjectMemoryItem).not.toHaveBeenCalled()
  })

  it("answers 404 for a project of another office the envelope does not pin", async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)
    vi.mocked(findProjectTenancy).mockResolvedValueOnce({ organizationId: 'org_other', deletedAt: null, status: 'active' } as never)

    const response = await POST(makeRequest(validProjectPayload, REAL_TOKEN, { projectId: null }))

    expect(response.status).toBe(404)
    expect(createProjectMemoryItemForProject).not.toHaveBeenCalled()
  })

  it("writes organization memory into the envelope's office when the body names none", async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)
    vi.stubEnv('ALLOW_AGENT_ORG_MEMORY', 'true')
    vi.mocked(organizationExists).mockResolvedValue(true)
    vi.mocked(createProjectMemoryItem).mockResolvedValue(makeMemoryItem({ scope: 'organization', projectId: null }))

    const response = await POST(
      makeRequest({ scope: 'organization', kind: 'preference', content: 'Prefer metric units.' }, REAL_TOKEN, { projectId: null })
    )

    expect(response.status).toBe(201)
    expect(createProjectMemoryItem).toHaveBeenCalledWith(
      expect.objectContaining({ scope: 'organization', organizationId: 'org_1' }),
      expect.anything()
    )
  })
})
