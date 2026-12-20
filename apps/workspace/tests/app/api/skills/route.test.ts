/**
 * @vitest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: vi.fn(),
}))

vi.mock('@/lib/skills/service', () => ({
  listSkills: vi.fn(),
  createSkill: vi.fn(),
}))

import { GET, POST } from '@/app/api/skills/route'
import { requireAuthorizedSession } from '@/lib/auth/require-auth'
import { listSkills, createSkill } from '@/lib/skills/service'
import type { AuthorizedSession } from '@/lib/auth/types'

const mockSession = vi.mocked(requireAuthorizedSession)
const mockList = vi.mocked(listSkills)
const mockCreate = vi.mocked(createSkill)
const validBody = { name: 'my-skill', description: 'Does things.', body: 'Body text.' }

const session: Omit<AuthorizedSession, 'featureFlags'> & { featureFlags: string[] | null } = {
  userId: 'user_1',
  email: 'user@example.com',
  name: null,
  accessToken: 'tok',
  organizationId: 'org_1',
  organizationMembershipId: 'om_1',
  role: 'member',
  permissions: [],
  featureFlags: null,
}

function req(body?: unknown): Request {
  return new Request('http://localhost/api/skills', {
    method: body ? 'POST' : 'GET',
    ...(body ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}),
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('REQUIRE_AUTH', 'true')
  session.featureFlags = null
  mockSession.mockResolvedValue(session as unknown as AuthorizedSession)
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('GET /api/skills', () => {
  it('returns 403 feature-disabled when the skills gate is off (default)', async () => {
    const res = await GET(req())
    expect(res.status).toBe(403)
    expect(await res.json()).toMatchObject({ code: 'feature_disabled', feature: 'skills' })
    expect(mockList).not.toHaveBeenCalled()
  })
})

describe('POST /api/skills', () => {
  it('returns 403 feature-disabled when off, before validating the body', async () => {
    const res = await POST(req(validBody))
    expect(res.status).toBe(403)
    expect(mockCreate).not.toHaveBeenCalled()
  })

  it('returns 400 on an invalid body when the skills flag is on', async () => {
    session.featureFlags = ['skills']
    const res = await POST(req({ description: 'no name or body' }))
    expect(res.status).toBe(400)
    expect(mockCreate).not.toHaveBeenCalled()
  })
})
