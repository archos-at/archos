/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const listOrganizationMemberships = vi.fn()
vi.mock('@/lib/workos/client', () => ({
  getWorkOS: () => ({ userManagement: { listOrganizationMemberships } }),
}))

const held = vi.hoisted(() => vi.fn())
vi.mock('./resource-check', () => ({ effectiveResourcePermissions: held }))
vi.mock('./org-role-permissions', () => ({ rolesHoldPermission: async () => false }))
vi.mock('@/lib/projects/repository', () => ({
  findProjectTenancy: async () => ({ id: 'p1', organizationId: 'org_1', deletedAt: null, status: 'closed' }),
}))

import { lookupSubjectMembership, resolveSubjectMembership, roleOpensProjectStrict, userHoldsProjectPermissionStrict } from './project-membership'
import { setCacheStore } from '@/lib/cache'
import { MapCacheStore } from '@/test-utils/cache-store'

const MEMBERSHIP = { id: 'om_anna', role: { slug: 'member' } }

describe('resolveSubjectMembership', () => {
  let store: MapCacheStore

  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    store = new MapCacheStore()
    setCacheStore(store)
  })

  it('does not cache a failed lookup as "not a member"', async () => {
    listOrganizationMemberships.mockRejectedValueOnce(new Error('workos 429'))
    listOrganizationMemberships.mockResolvedValueOnce({ data: [MEMBERSHIP] })

    await expect(resolveSubjectMembership('org_1', 'u-anna')).resolves.toBeNull()
    expect(store.map.size).toBe(0)

    await expect(resolveSubjectMembership('org_1', 'u-anna')).resolves.toEqual({
      organizationMembershipId: 'om_anna',
      role: 'member',
      roles: ['member'],
    })
  })

  it('caches an answered "not a member"', async () => {
    listOrganizationMemberships.mockResolvedValue({ data: [] })

    await resolveSubjectMembership('org_1', 'u-stranger')
    await resolveSubjectMembership('org_1', 'u-stranger')

    expect(listOrganizationMemberships).toHaveBeenCalledTimes(1)
  })

  it('lets a caller that cannot undo "not a member" tell a failed lookup from an answered one', async () => {
    listOrganizationMemberships.mockRejectedValueOnce(new Error('workos 503'))
    await expect(lookupSubjectMembership('org_1', 'u-anna')).rejects.toThrow('workos 503')
    expect(store.map.size).toBe(0)

    listOrganizationMemberships.mockResolvedValueOnce({ data: [] })
    await expect(lookupSubjectMembership('org_1', 'u-gone')).resolves.toBeNull()
  })
})

describe('a closed project, which the whole office may read', () => {
  it('is opened by a role only to who holds one', async () => {
    setCacheStore(new MapCacheStore())
    listOrganizationMemberships.mockResolvedValue({ data: [MEMBERSHIP] })
    held.mockResolvedValueOnce(new Set())
    expect(await userHoldsProjectPermissionStrict({ organizationId: 'org_1' }, 'p1', 'u-anna', 'project:view')).toBe(true)
    expect(await roleOpensProjectStrict({ organizationId: 'org_1' }, 'p1', 'u-anna')).toBe(false)
    held.mockResolvedValueOnce(new Set(['project:view']))
    expect(await roleOpensProjectStrict({ organizationId: 'org_1' }, 'p1', 'u-anna')).toBe(true)
  })
})
