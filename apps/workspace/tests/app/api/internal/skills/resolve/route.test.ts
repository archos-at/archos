/**
 * @vitest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: vi.fn(),
}))

vi.mock('@/lib/skills/service', () => ({
  resolveSkillsForAgent: vi.fn(),
}))

import { GET } from '@/app/api/internal/skills/resolve/route'
import { resolveSkillsForAgent } from '@/lib/skills/service'

const mockResolve = vi.mocked(resolveSkillsForAgent)

const REAL_TOKEN = 'a-real-secret-token'

function makeRequest(url: string, token?: string): Request {
  return new Request(`https://example.test${url}`, {
    headers: token ? { 'x-grid-internal-token': token } : {},
  })
}

const resolvedSkill = {
  id: null,
  name: 'data-table-analysis',
  description: 'Analyze tables.',
  body: '# Skill',
  metadata: {},
  origin: 'platform' as const,
  scope: 'platform' as const,
  delivery: null,
  revision: '',
  files: [],
}

beforeEach(() => {
  vi.clearAllMocks()
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('GET /api/internal/skills/resolve', () => {
  it('returns 503 when the internal token is unconfigured', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', '')
    const res = await GET(makeRequest('/api/internal/skills/resolve?organization_id=org_1', REAL_TOKEN))
    expect(res.status).toBe(503)
    expect(mockResolve).not.toHaveBeenCalled()
  })

  it('returns 403 without the token header', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)
    const res = await GET(makeRequest('/api/internal/skills/resolve?organization_id=org_1'))
    expect(res.status).toBe(403)
  })

  it('answers the platform skills every office has without an organization_id', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)
    mockResolve.mockResolvedValue({ skills: [resolvedSkill] })
    const res = await GET(makeRequest('/api/internal/skills/resolve?user_id=user_7&agent=researcher', REAL_TOKEN))
    expect(res.status).toBe(200)
    expect(mockResolve).toHaveBeenCalledWith(null, 'researcher')
  })

  it('resolves skills for an organization and optional agent', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)
    mockResolve.mockResolvedValue({ skills: [resolvedSkill] })
    const res = await GET(
      makeRequest('/api/internal/skills/resolve?organization_id=org_1&agent=deep_researcher', REAL_TOKEN)
    )
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ skills: [resolvedSkill] })
    expect(mockResolve).toHaveBeenCalledWith('org_1', 'deep_researcher', { userId: null, projectId: null })
  })

  it('resolves for the person and the project the turn names', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)
    mockResolve.mockResolvedValue({ skills: [] })
    const project = '6f0c2f8e-6a4e-4a3e-9f6a-1c2d3e4f5a6b'
    await GET(
      makeRequest(`/api/internal/skills/resolve?organization_id=org_1&project_id=${project}&user_id=user_7`, REAL_TOKEN)
    )
    expect(mockResolve).toHaveBeenCalledWith('org_1', undefined, { userId: 'user_7', projectId: project })
  })

  it('omits the agent argument when the query has none', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)
    mockResolve.mockResolvedValue({ skills: [] })
    await GET(makeRequest('/api/internal/skills/resolve?organization_id=org_1', REAL_TOKEN))
    expect(mockResolve).toHaveBeenCalledWith('org_1', undefined, { userId: null, projectId: null })
  })
})
