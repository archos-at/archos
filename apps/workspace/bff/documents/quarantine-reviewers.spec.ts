// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/authz/project-membership', () => ({ resolveSubjectMembership: vi.fn(), userHoldsProjectPermission: vi.fn() }))
vi.mock('@/lib/authz/org-role-permissions', () => ({ rolesHoldPermission: vi.fn() }))
vi.mock('@/lib/authz/folder-access', () => ({ isFolderVisibleToMember: vi.fn(async () => true) }))

import { rolesHoldPermission } from '@/lib/authz/org-role-permissions'
import { ORG_PERMISSIONS } from '@/lib/authz/permissions'
import { resolveSubjectMembership } from '@/lib/authz/project-membership'
import { isQuarantineReviewer } from './quarantine-reviewers'

beforeEach(() => {
  vi.mocked(resolveSubjectMembership).mockResolvedValue({ organizationMembershipId: 'om-admin', roles: ['admin'], role: 'admin' })
  vi.mocked(rolesHoldPermission).mockImplementation(async (_organizationId, _roles, permission) => permission === ORG_PERMISSIONS.projectsAdminister)
})

describe('who is told about a held upload', () => {
  it('nobody about one on a personal shelf, not even an administrator: only its owner sees it', async () => {
    await expect(isQuarantineReviewer('org-1', { scope: 'personal', projectId: null, folderId: null }, 'u-admin')).resolves.toBe(false)
  })

  it.each(['project', 'office_shelf', 'session'] as const)('the administrator about one on the %s shelf', async (scope) => {
    await expect(isQuarantineReviewer('org-1', { scope, projectId: null, folderId: null }, 'u-admin')).resolves.toBe(true)
  })
})
