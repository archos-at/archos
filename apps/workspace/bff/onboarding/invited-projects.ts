import 'server-only'
import { ApiError } from '@/lib/api/errors'
import { resolvePinnedRequesterSessionStrict } from '@/lib/auth/pinned-session'
import { lookupSubjectMembership, roleOpensProjectStrict } from '@/lib/authz/project-membership'
import { bestEffort } from '@/lib/best-effort'
import type { InvitationProjectRow } from '@/lib/db/schema/invitation-projects'
import { withTenant } from '@/lib/db/tenant-context'
import { deleteInvitedProject, listInvitedProjects } from '@/lib/organizations/invitation-projects-repository'
import { isExpiredForGood } from '@/lib/organizations/invitation-wire'
import { setProjectMemberRole } from '@/lib/projects/members-service'
import { getWorkOS } from '@/lib/workos/client'

interface Joiner {
  organizationId: string
  userId: string
}

async function invitationsOf(organizationId: string) {
  const page = await getWorkOS().userManagement.listInvitations({ organizationId, limit: 100 })
  return new Map((await page.autoPagination()).map((invitation) => [invitation.id, invitation]))
}

const isFinalRefusal = (error: unknown): boolean => error instanceof ApiError && error.status < 500

/** Gives the role as the person who invited, so it takes the rights they have now, not those they had then. */
async function openProject({ organizationId, userId }: Joiner, { projectId, roleSlug, invitedBy }: InvitationProjectRow): Promise<boolean> {
  if (await roleOpensProjectStrict({ organizationId }, projectId, userId)) return true
  const [inviter, membership] = await Promise.all([
    resolvePinnedRequesterSessionStrict({ organizationId, userId: invitedBy, email: null }),
    lookupSubjectMembership(organizationId, userId),
  ])
  if (!membership) throw new Error(`${userId} accepted an invitation but is not an active member yet`)
  if (!inviter) return false
  const { organizationMembershipId } = membership
  await setProjectMemberRole(inviter, projectId, { organizationMembershipId, roleSlug })
  return true
}

/** Opens the projects a person was invited to, once they are in the office, and answers which they can open. */
export async function joinInvitedProjects(joiner: Joiner): Promise<string[]> {
  return withTenant(joiner, async () => {
    const waiting = await listInvitedProjects(joiner.organizationId)
    if (waiting.length === 0) return []
    const invitations = await invitationsOf(joiner.organizationId)
    const joined: string[] = []
    for (const row of waiting) {
      const invitation = invitations.get(row.invitationId)
      const over = invitation !== undefined && (invitation.state === 'revoked' || isExpiredForGood(invitation))
      const theirs = invitation?.state === 'accepted' && invitation.acceptedUserId === joiner.userId
      if (!over && !theirs) continue
      try {
        if (theirs && (await openProject(joiner, row))) joined.push(row.projectId)
      } catch (error) {
        console.warn(`[invited-projects] project ${row.projectId} could not be opened to ${joiner.userId}:`, error)
        if (!isFinalRefusal(error)) continue
      }
      await bestEffort('forgetting an invitation that was served', () => deleteInvitedProject(row))
    }
    return joined
  })
}
