/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const membership = vi.hoisted(() => ({ lookupSubjectMembership: vi.fn(), userHoldsProjectPermissionStrict: vi.fn() }))
vi.mock('@/lib/authz/project-membership', () => membership)

import { ownerGone, ownersGone } from './run-owner'
import { RUN_REFUSED_BECAUSE } from './run-refusals'

const owned = { organizationId: 'org_1', projectId: 'p1', requesterUserId: 'user_old' }

beforeEach(() => {
  vi.clearAllMocks()
  membership.lookupSubjectMembership.mockResolvedValue({ role: 'member' })
  membership.userHoldsProjectPermissionStrict.mockResolvedValue(true)
})

describe('ownerGone', () => {
  it('tells who left the office from who left the project, and names nobody who may still use it', async () => {
    expect(await ownerGone(owned)).toBeNull()
    membership.userHoldsProjectPermissionStrict.mockResolvedValue(false)
    expect(await ownerGone(owned)).toBe(RUN_REFUSED_BECAUSE.requesterLeftProject)
    membership.lookupSubjectMembership.mockResolvedValue(null)
    expect(await ownerGone(owned)).toBe(RUN_REFUSED_BECAUSE.requesterLeft)
  })

  it('needs only one of the rights a run needs', async () => {
    membership.userHoldsProjectPermissionStrict.mockImplementation(async (_session, _project, _user, permission) => permission === 'project:edit')
    expect(await ownerGone(owned)).toBeNull()
  })

  it('never calls somebody gone whose standing cannot be read', async () => {
    membership.lookupSubjectMembership.mockRejectedValue(new Error('away'))
    await expect(ownerGone(owned)).rejects.toThrow('away')
    expect(await ownersGone('org_1', 'p1', ['user_old', 'user_old'])).toEqual(new Set())
    expect(membership.lookupSubjectMembership).toHaveBeenCalledTimes(2)
  })
})
