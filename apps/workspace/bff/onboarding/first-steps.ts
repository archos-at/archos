import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { hasPermission, ORG_PERMISSIONS } from '@/lib/authz/permissions'
import { colleaguesToAsk } from '@/lib/organizations/colleagues-to-ask'
import { organizationHasProject } from '@/lib/projects/repository'
import { listProjects } from '@/lib/projects/service'
import { joinInvitedProjects } from './invited-projects'

export interface FirstSteps {
  canCreate: boolean
  canInvite: boolean
  /** Who can add the person to the projects the office already has; null while the office has none. */
  addedBy: string[] | null
}

/** What a person without a project needs to start; null once they see one. */
export async function firstStepsFor(session: AuthorizedSession): Promise<FirstSteps | null> {
  if ((await listProjects(session)).length > 0) return null
  const { organizationId } = session
  if ((await joinInvitedProjects(session)).length > 0) return null
  return {
    canCreate: hasPermission(session, ORG_PERMISSIONS.projectsCreate),
    canInvite: hasPermission(session, ORG_PERMISSIONS.membersManage),
    addedBy: (await organizationHasProject(organizationId)) ? await colleaguesToAsk(organizationId, ORG_PERMISSIONS.projectsAdminister) : null,
  }
}
