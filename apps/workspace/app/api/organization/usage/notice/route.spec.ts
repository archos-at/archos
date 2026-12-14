/**
 * @vitest-environment node
 */
import { SessionRequiredError } from '@/lib/api/errors'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const session = { userId: 'user-1', organizationId: 'org-1', email: 'm@grid.com', role: 'member', permissions: [] as string[] }
const requireAuthorizedSession = vi.fn(async () => session)
vi.mock('@/lib/auth/require-auth', () => ({ requireAuthorizedSession: () => requireAuthorizedSession() }))

const getChatUsageNotice = vi.fn()
vi.mock('@/lib/budgets/service', () => ({ getChatUsageNotice: (...args: unknown[]) => getChatUsageNotice(...args) }))

import { GET } from './route'

const request = (query = ''): Request => new Request(`http://localhost/api/organization/usage/notice${query}`)

describe('GET /api/organization/usage/notice', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    requireAuthorizedSession.mockImplementation(async () => session)
  })

  it('refuses an unauthenticated caller before reading any budget', async () => {
    requireAuthorizedSession.mockRejectedValueOnce(new SessionRequiredError())
    expect((await GET(request())).status).toBe(403)
    expect(getChatUsageNotice).not.toHaveBeenCalled()
  })
})
