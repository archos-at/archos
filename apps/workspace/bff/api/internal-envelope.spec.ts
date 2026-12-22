/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/authz/project-membership', () => ({ resolveSubjectMembership: vi.fn(), lookupSubjectMembership: vi.fn() }))
vi.mock('@/lib/workos/feature-flags', () => ({ enabledFlagsForOrganization: vi.fn(async () => []) }))
vi.mock('@/lib/auth/person', () => ({ resolvePerson: vi.fn(async () => ({ name: null, email: null, organizationName: null })) }))
vi.mock('@/lib/authz/org-role-permissions', () => ({
  rolePermissions: vi.fn(async () => new Set()),
  lookupRolePermissions: vi.fn(async () => new Set()),
}))

import { ForbiddenError, isAuthzRefusal } from '@/lib/api/errors'
import { lookupSubjectMembership, resolveSubjectMembership } from '@/lib/authz/project-membership'
import type { VerifiedRequestContext } from '@/lib/request-context'
import { requirePinnedSession } from './internal-envelope'

const context = { organizationId: 'org_1', userId: 'user_1' } as VerifiedRequestContext

beforeEach(() => {
  vi.mocked(resolveSubjectMembership).mockResolvedValue(null)
})

describe('requirePinnedSession', () => {
  it('is the session of a member', async () => {
    vi.mocked(lookupSubjectMembership).mockResolvedValue({ organizationMembershipId: 'om_1', role: 'member', roles: ['member'] })
    expect(await requirePinnedSession(context)).toMatchObject({ userId: 'user_1', organizationId: 'org_1', role: 'member' })
  })

  it('refuses a person who is not a member', async () => {
    vi.mocked(lookupSubjectMembership).mockResolvedValue(null)
    await expect(requirePinnedSession(context)).rejects.toBeInstanceOf(ForbiddenError)
  })

  it('lets nobody in while the membership cannot be read, and does not call it a refusal', async () => {
    vi.mocked(lookupSubjectMembership).mockRejectedValue(new Error('WorkOS 503'))
    const failure = await requirePinnedSession(context).then(() => 'let in', (error: unknown) => error)
    expect(failure).toBeInstanceOf(Error)
    expect(isAuthzRefusal(failure)).toBe(false)
  })
})
