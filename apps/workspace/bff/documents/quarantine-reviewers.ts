import 'server-only'

import { isFolderVisibleToMember } from '@/lib/authz/folder-access'
import { rolesHoldPermission } from '@/lib/authz/org-role-permissions'
import { ORG_PERMISSIONS } from '@/lib/authz/permissions'
import {
  lookupSubjectMembership,
  resolveSubjectMembership,
  userHoldsProjectPermission,
  userHoldsProjectPermissionStrict,
} from '@/lib/authz/project-membership'
import type { Document } from '@/lib/db/schema/documents'

/** With `strict`, a role lookup that fails throws; without, the person counts as no reviewer. */
export async function isQuarantineReviewer(
  organizationId: string,
  document: Pick<Document, 'scope' | 'projectId' | 'folderId'>,
  userId: string,
  { strict = false }: { strict?: boolean } = {}
): Promise<boolean> {
  if (document.scope === 'personal') return false
  const membership = await (strict ? lookupSubjectMembership : resolveSubjectMembership)(organizationId, userId)
  if (!membership) return false
  if (await rolesHoldPermission(organizationId, membership.roles, ORG_PERMISSIONS.projectsAdminister, { strict })) return true
  if (document.scope === 'office_shelf') {
    return rolesHoldPermission(organizationId, membership.roles, ORG_PERMISSIONS.officeShelfManage, { strict })
  }
  if (document.scope !== 'project' || !document.projectId) return false
  const holds = strict ? userHoldsProjectPermissionStrict : userHoldsProjectPermission
  const manages = await holds({ organizationId }, document.projectId, userId, 'project:manage')
  if (!manages) return false
  return isFolderVisibleToMember(organizationId, document.projectId, document.folderId, userId)
}
