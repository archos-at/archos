import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { hasPermission, ORG_PERMISSIONS } from '@/lib/authz/permissions'
import { listProjects } from '@/lib/projects/service'

export interface FirstSteps {
  canCreate: boolean
  canInvite: boolean
}

/** What a person without a project needs to start; null once they see one. */
export async function firstStepsFor(session: AuthorizedSession): Promise<FirstSteps | null> {
  if ((await listProjects(session)).length > 0) return null
  return {
    canCreate: hasPermission(session, ORG_PERMISSIONS.projectsCreate),
    canInvite: hasPermission(session, ORG_PERMISSIONS.membersManage),
  }
}
