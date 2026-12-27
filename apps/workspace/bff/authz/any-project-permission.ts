import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { ProjectPermission } from './permissions'
import { userHoldsProjectPermission } from './project-membership'

export async function userHoldsAnyProjectPermission(
  tenant: Pick<AuthorizedSession, 'organizationId'>,
  projectId: string,
  userId: string,
  permissions: readonly ProjectPermission[]
): Promise<boolean> {
  for (const permission of permissions) {
    if (await userHoldsProjectPermission(tenant, projectId, userId, permission)) return true
  }
  return false
}
