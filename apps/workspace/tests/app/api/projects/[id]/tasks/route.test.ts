/**
 * @vitest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: vi.fn(),
}))

vi.mock('@/lib/jobs/service', () => ({
  listJobs: vi.fn(),
  createJob: vi.fn(),
}))

import { GET, POST } from '@/app/api/projects/[id]/tasks/route'
import { requireAuthorizedSession } from '@/lib/auth/require-auth'
import { listJobs, createJob } from '@/lib/jobs/service'
import type { AuthorizedSession } from '@/lib/auth/types'

const mockSession = vi.mocked(requireAuthorizedSession)
const mockList = vi.mocked(listJobs)
const mockCreate = vi.mocked(createJob)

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

function makeParams(id: string): { params: Promise<{ id: string }> } {
  return { params: Promise.resolve({ id }) }
}

const validBody = { name: 'Weekly', prompt: 'Fasse die Woche zusammen.' }

function req(body?: unknown): Request {
  return new Request('http://localhost/api/projects/proj_1/tasks', {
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

describe('GET /api/projects/[id]/tasks', () => {
  it('returns 403 feature-disabled when the gate is off (default)', async () => {
    const res = await GET(req(), makeParams('proj_1'))
    expect(res.status).toBe(403)
    expect(await res.json()).toMatchObject({ code: 'feature_disabled', feature: 'skills' })
    expect(mockList).not.toHaveBeenCalled()
  })

  it('refuses tasks where the organization has skills but no task automation', async () => {
    session.featureFlags = ['skills']
    const res = await GET(req(), makeParams('proj_1'))
    expect(res.status).toBe(403)
    expect(await res.json()).toMatchObject({ code: 'feature_disabled', feature: 'task-automation' })
    expect(mockList).not.toHaveBeenCalled()
  })
})

describe('POST /api/projects/[id]/tasks', () => {
  it('returns 403 feature-disabled when off, before validating the body', async () => {
    const res = await POST(req(validBody), makeParams('proj_1'))
    expect(res.status).toBe(403)
    expect(mockCreate).not.toHaveBeenCalled()
  })
})
