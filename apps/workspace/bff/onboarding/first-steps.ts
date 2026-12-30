import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { hasPermission, ORG_PERMISSIONS } from '@/lib/authz/permissions'
import { activeMembersHolding } from '@/lib/organizations/members-holding'
import { organizationHasProject } from '@/lib/projects/repository'
import { listProjects } from '@/lib/projects/service'
import { resolvePeople } from '@/lib/sharing/directory'
import { joinInvitedProjects } from './invited-projects'

export interface FirstSteps {
  canCreate: boolean
  canInvite: boolean
  /** Who can add the person to the projects the office already has; null while the office has none. */
  addedBy: string[] | null
}

const NAMED_COLLEAGUES = 3

async function whoAddsToProjects(organizationId: string): Promise<string[]> {
  try {
    const ids = await activeMembersHolding(organizationId, ORG_PERMISSIONS.projectsAdminister)
    return [...(await resolvePeople(organizationId, ids)).values()]
      .map((person) => person.name)
      .sort((a, b) => a.localeCompare(b))
      .slice(0, NAMED_COLLEAGUES)
  } catch (error) {
    console.warn(`[first-steps] who adds people to projects could not be read for ${organizationId}:`, error)
    return []
  }
}

/** What a person without a project needs to start; null once they see one. */
export async function firstStepsFor(session: AuthorizedSession): Promise<FirstSteps | null> {
  if ((await listProjects(session)).length > 0) return null
  const { organizationId } = session
  if ((await joinInvitedProjects(session)).length > 0) return null
  return {
    canCreate: hasPermission(session, ORG_PERMISSIONS.projectsCreate),
    canInvite: hasPermission(session, ORG_PERMISSIONS.membersManage),
    addedBy: (await organizationHasProject(organizationId)) ? await whoAddsToProjects(organizationId) : null,
  }
}
