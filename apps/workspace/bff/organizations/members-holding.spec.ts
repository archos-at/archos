/**
 * @vitest-environment node
 */
import { describe, expect, it, vi } from 'vitest'

const membership = (userId: string, ...roles: string[]) => ({ userId, status: 'active', role: { slug: roles[0] }, roles: roles.map((slug) => ({ slug })) })
const paged = <T>(first: T[], rest: T[]) => async ({ limit }: { limit?: number }) => ({
  data: first,
  autoPagination: async () => (limit ? first : [...first, ...rest]),
})
vi.mock('@/lib/workos/client', () => ({
  getWorkOS: () => ({
    userManagement: {
      listOrganizationMemberships: paged([membership('anna', 'admin'), membership('ben', 'member')], [membership('clara', 'member', 'admin')]),
      listUsers: paged([{ id: 'anna', email: 'anna@office.example' }], [{ id: 'clara', email: 'clara@office.example', firstName: 'Clara' }]),
    },
  }),
}))
vi.mock('@/lib/authz/org-role-permissions', () => ({
  rolesHoldPermission: async (_organizationId: string, roles: readonly string[]) => roles.includes('admin'),
}))

import { activeMembersHolding } from './members-holding'
import { listOrganizationMembers, listOrganizationMembersWithRoles } from './service'

describe('the people of an office', () => {
  it('finds who holds a permission through any of their roles, past the first page', async () => {
    expect(await activeMembersHolding('org_1', 'org:settings:manage')).toEqual(['anna', 'clara'])
  })

  it('lists and names everyone, not only the first page', async () => {
    expect((await listOrganizationMembers('org_1')).map(({ id }) => id)).toEqual(['anna', 'clara'])
    expect((await listOrganizationMembersWithRoles('org_1')).at(-1)).toMatchObject({ id: 'clara', name: 'Clara', roles: ['member', 'admin'] })
  })
})
