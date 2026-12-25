import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { lookupSubjectMembership, resolveSubjectMembership } from '@/lib/authz/project-membership'
import { lookupRolePermissions, rolePermissions } from '@/lib/authz/org-role-permissions'
import { enabledFlagsForOrganization } from '@/lib/workos/feature-flags'
import { resolvePerson } from './person'

export interface PinnedRequester {
  userId: string
  email: string | null
  organizationId: string
}

export async function resolvePinnedRequesterSession(requester: PinnedRequester): Promise<AuthorizedSession | null> {
  const session = await resolveMemberSession(requester)
  return session && { ...session, pinnedForTurn: true }
}

export async function resolveMemberSession(requester: PinnedRequester): Promise<AuthorizedSession | null> {
  const membership = await resolveSubjectMembership(requester.organizationId, requester.userId)
  return sessionFor(requester, membership, rolePermissions)
}

export const MEMBERSHIP_RETRY_MS = 2_000

export type MembershipNow = 'member' | 'left' | 'unknown'

export async function membershipNow({ userId, organizationId }: Pick<AuthorizedSession, 'userId' | 'organizationId'>): Promise<MembershipNow> {
  try {
    return (await lookupSubjectMembership(organizationId, userId))?.role ? 'member' : 'left'
  } catch (error) {
    console.warn('[auth] membership could not be read; the open stream tells nothing new until it can', error)
    return 'unknown'
  }
}

export async function resolvePinnedRequesterSessionStrict(
  requester: PinnedRequester,
): Promise<AuthorizedSession | null> {
  const membership = await lookupSubjectMembership(requester.organizationId, requester.userId)
  const session = await sessionFor(requester, membership, lookupRolePermissions)
  return session && { ...session, pinnedForTurn: true }
}

async function sessionFor(
  requester: PinnedRequester,
  membership: Awaited<ReturnType<typeof lookupSubjectMembership>>,
  permissionsOf: typeof rolePermissions,
): Promise<AuthorizedSession | null> {
  if (!membership || !membership.role) return null

  const [featureFlags, person, permissions] = await Promise.all([
    enabledFlagsForOrganization(requester.organizationId),
    resolvePerson(requester.organizationId, requester.userId),
    permissionsOf(requester.organizationId, membership.roles),
  ])

  return {
    userId: requester.userId,
    email: requester.email ?? person.email ?? '',
    name: person.name,
    organizationName: person.organizationName,
    accessToken: '',
    organizationId: requester.organizationId,
    organizationMembershipId: membership.organizationMembershipId,
    role: membership.role,
    roles: membership.roles,
    permissions: [...permissions],
    featureFlags,
  }
}
