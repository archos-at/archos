import 'server-only'
import { userHoldsAnyProjectPermission } from '@/lib/authz/any-project-permission'
import { filterUsersWhoMayWriteFolder } from '@/lib/authz/folder-access'
import { DOCUMENT_WRITE_PERMISSIONS } from '@/lib/authz/folder-access-rule'
import { rolesHoldPermission } from '@/lib/authz/org-role-permissions'
import { ORG_PERMISSIONS } from '@/lib/authz/permissions'
import { resolveSubjectMembership } from '@/lib/authz/project-membership'
import { loadOrganizationDirectory } from '@/lib/sharing/directory'

async function managesOfficeShelf(organizationId: string, userId: string): Promise<boolean> {
  const membership = await resolveSubjectMembership(organizationId, userId)
  return membership !== null && rolesHoldPermission(organizationId, membership.roles, ORG_PERMISSIONS.officeShelfManage)
}

export interface NormDeciders {
  deciders: string[]
  managers: string[]
}

export async function normDecidersOf(
  organizationId: string,
  projectId: string,
  folderIds: readonly (string | null)[],
  except: string
): Promise<NormDeciders> {
  const directory = await loadOrganizationDirectory(organizationId)
  const managing = await Promise.all(
    [...directory.keys()]
      .filter((userId) => userId !== except)
      .map(async (userId) => ((await managesOfficeShelf(organizationId, userId)) ? userId : null))
  )
  const managers = managing.filter((userId): userId is string => userId !== null)
  const writing = await Promise.all(
    managers.map(async (userId) =>
      (await userHoldsAnyProjectPermission({ organizationId }, projectId, userId, DOCUMENT_WRITE_PERMISSIONS)) ? userId : null
    )
  )
  let deciders = writing.filter((userId): userId is string => userId !== null)
  for (const folderId of new Set(folderIds)) {
    deciders = [...(await filterUsersWhoMayWriteFolder(organizationId, projectId, folderId, deciders))]
  }
  return { deciders, managers: managers.flatMap((userId) => directory.get(userId)?.name ?? []) }
}
