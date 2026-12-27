import 'server-only'
import { getUserSession } from '@/lib/auth/session'
import type { AuthorizedSession } from '@/lib/auth/types'
import { isCadConnectorEnabled } from '@/lib/authz/feature-flags'
import { bestEffort } from '@/lib/best-effort'
import { isOrgAdmin } from '@/lib/authz/organizations'
import { hasPermission, ORG_PERMISSIONS } from '@/lib/authz/permissions'
import { getOrganizationDisplayName, switchableOrganizations } from '@/lib/organizations/service'
import type { SwitchableOrganization } from '@/lib/organizations/switchable'

/** What the page beside the CAD program knows of the office it is signed in to; neither lookup ever fails it. */
export async function officeOf(
  session: AuthorizedSession
): Promise<{ name: string | null; organizations: SwitchableOrganization[]; canCreateProjects: boolean; managesOffice: boolean }> {
  const [name, organizations] = await Promise.all([
    getOrganizationDisplayName(session.organizationId),
    switchableOrganizations(session.organizationId, session.userId),
  ])
  return { name, organizations, canCreateProjects: hasPermission(session, ORG_PERMISSIONS.projectsCreate), managesOffice: isOrgAdmin(session) }
}

/** For a chat page: null where the office has no CAD connection, and where that could not be asked. */
export const officeBesideModel = (): ReturnType<typeof forChat> => bestEffort('the office beside the open model', forChat)

async function forChat(): Promise<Awaited<ReturnType<typeof officeOf>> | null> {
  const session = await getUserSession()
  if (!session?.organizationId || !session.organizationMembershipId) return null
  return isCadConnectorEnabled(session) ? officeOf(session as AuthorizedSession) : null
}
