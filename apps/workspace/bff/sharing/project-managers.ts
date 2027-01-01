import 'server-only'

import { PERMISSION_CHECKS_AT_ONCE, userHoldsProjectPermission } from '@/lib/authz/project-membership'
import type { DOCUMENT_WRITE_PERMISSIONS } from '@/lib/authz/folder-access-rule'
import { inPool } from '@/lib/utils/in-pool'
import { loadOrganizationDirectory } from './directory'

type AskedPermission = 'project:view' | 'project:manage' | (typeof DOCUMENT_WRITE_PERMISSIONS)[number]

export const holds = (organizationId: string, projectId: string, userId: string, permission: AskedPermission) =>
  userHoldsProjectPermission({ organizationId }, projectId, userId, permission).catch(() => false)

export async function projectManagers(organizationId: string, projectId: string, label: string): Promise<string[]> {
  const directory = await loadOrganizationDirectory(organizationId)
  if (directory.size === 0) console.warn(`[project-managers] nobody to tell about ${label}: the directory is empty`)
  const verdicts = await inPool([...directory.keys()], PERMISSION_CHECKS_AT_ONCE, async (userId) =>
    (await holds(organizationId, projectId, userId, 'project:manage')) ? userId : null,
  )
  return verdicts.filter((userId): userId is string => userId !== null)
}
