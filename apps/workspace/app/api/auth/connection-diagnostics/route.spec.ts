/**
 * @vitest-environment node
 */
import { SessionRequiredError } from '@/lib/api/errors'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const session = {
  userId: 'user-1',
  organizationId: 'org-1',
  email: 'member@grid.com',
  role: 'member',
  permissions: [] as string[],
}

const requireAuthorizedSession = vi.fn(async () => session)

vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: () => requireAuthorizedSession(),
}))

const getConnectionDiagnostics = vi.fn()

vi.mock('@/lib/budgets/service', () => ({
  getConnectionDiagnostics: (...args: unknown[]) => getConnectionDiagnostics(...args),
}))

import { GET } from './route'

const request = (url = 'http://localhost/api/auth/connection-diagnostics'): Request =>
  new Request(url)

describe('GET /api/auth/connection-diagnostics', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    requireAuthorizedSession.mockImplementation(async () => session)
  })

  it('rejects an unauthenticated caller and never runs the budget check', async () => {
    requireAuthorizedSession.mockRejectedValueOnce(new SessionRequiredError())
    const res = await GET(request())
    expect(res.status).toBe(403)
    expect(getConnectionDiagnostics).not.toHaveBeenCalled()
  })
})
