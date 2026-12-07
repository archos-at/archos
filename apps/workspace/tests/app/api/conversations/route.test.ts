/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  getDb: vi.fn(),
}))

vi.mock('@/lib/sharing/repository', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/sharing/repository')>()),
  resourceIdsWithGrants: vi.fn(async () => new Set<string>()),
}))

vi.mock('@/lib/conversations/restricted-use', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/conversations/restricted-use')>()),
  peopleWhoMayRead: vi.fn(async (_org: string, _id: string, userIds: readonly string[]) => new Set(userIds)),
  lockedConversationIds: vi.fn(async () => new Set<string>()),
}))

import { GET } from '@/app/api/conversations/route'
import { requireAuthorizedSession } from '@/lib/auth/require-auth'

const mockRequireAuthorizedSession = vi.mocked(requireAuthorizedSession)

const session = {
  userId: 'user_1',
  email: 'a@b.com',
  name: null,
  accessToken: 'tok',
  organizationId: 'org_1',
  organizationMembershipId: 'om_1',
  role: 'member' as const,
  permissions: [] as string[],
  featureFlags: null,
}

describe('/api/conversations', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockRequireAuthorizedSession.mockResolvedValue(session)
  })

  describe('GET', () => {
    it('returns 401 when not authenticated', async () => {
      mockRequireAuthorizedSession.mockRejectedValue(new Error('NEXT_REDIRECT'))

      const req = new Request('http://localhost:3000/api/conversations')

      await expect(GET(req)).rejects.toThrow('NEXT_REDIRECT')
    })
  })
})
