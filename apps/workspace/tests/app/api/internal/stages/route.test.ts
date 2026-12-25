/**
 * @vitest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: vi.fn(),
}))

vi.mock('@/lib/workos/feature-flags', () => ({
  enabledPostAnswerStages: vi.fn(),
  isOrgFeatureEnabled: vi.fn(),
  isTaskAutomationEnabledForOrg: vi.fn(),
}))

vi.mock('@/lib/projects/repository', () => ({ findProjectTenancy: vi.fn(async () => null) }))

import { GET } from '@/app/api/internal/stages/route'
import {
  enabledPostAnswerStages,
  isOrgFeatureEnabled,
  isTaskAutomationEnabledForOrg,
} from '@/lib/workos/feature-flags'

const mockEnabled = vi.mocked(enabledPostAnswerStages)
const mockTasks = vi.mocked(isTaskAutomationEnabledForOrg)

const REAL_TOKEN = 'a-real-secret-token'

function makeRequest(query: string, token?: string): Request {
  return new Request(`https://example.test/api/internal/stages${query}`, {
    headers: token ? { 'x-internal-token': token } : {},
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)
  mockEnabled.mockResolvedValue(['memory_reflection'])
  mockTasks.mockResolvedValue(true)
  vi.mocked(isOrgFeatureEnabled).mockResolvedValue(false)
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('GET /api/internal/stages', () => {
  it('refuses without the internal token', async () => {
    const res = await GET(makeRequest('?organizationId=org_123'))
    expect(res.status).toBe(403)
    expect(mockEnabled).not.toHaveBeenCalled()
    expect(mockTasks).not.toHaveBeenCalled()
  })

  it('rejects an organization id that is not a WorkOS id', async () => {
    const res = await GET(makeRequest('?organizationId=../../etc/passwd', REAL_TOKEN))
    expect(res.status).toBe(400)
    expect(mockEnabled).not.toHaveBeenCalled()
    expect(mockTasks).not.toHaveBeenCalled()
  })
})
