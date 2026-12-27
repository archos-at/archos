/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const session = {
  userId: 'user-1',
  organizationId: 'org-1',
  email: 'admin@grid.com',
  role: 'admin',
  permissions: adminPermissions(),
}

vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: vi.fn().mockImplementation(async () => session),
}))

vi.mock('@/lib/organizations/service', () => ({
  listOrganizationMembers: vi.fn().mockResolvedValue([
    { id: 'user_abc', email: 'a@grid.com', name: 'Anna Architekt' },
    { id: 'user_def', email: 'b@grid.com', name: null },
  ]),
}))

import { GET } from './route'
import { listOrganizationMembers } from '@/lib/organizations/service'
import { adminPermissions } from '@/test-utils/admin-permissions'

const request = (): Request => new Request('http://localhost/api/organization/members')

describe('GET /api/organization/members', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    session.role = 'admin'
    session.permissions = adminPermissions()
  })

  it('rejects non-admins', async () => {
    session.role = 'member'
    session.permissions = []
    expect((await GET(request())).status).toBe(403)
    expect(listOrganizationMembers).not.toHaveBeenCalled()
  })

  it('names the members to a billing admin, who sets their limits', async () => {
    session.role = 'org-billing-admin'
    session.permissions = ['org:budgets:manage']
    const res = await GET(request())
    expect(res.status).toBe(200)
    expect((await res.json()).members).toContainEqual({ id: 'user_abc', email: 'a@grid.com', name: 'Anna Architekt' })
  })
})
