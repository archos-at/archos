import 'server-only'
import { getCached } from '@/lib/cache'
import { getWorkOS } from '@/lib/workos/client'

export const ROLE_CACHE_TTL_MS = 60 * 1000

async function rolePermissionMap(organizationId: string): Promise<Record<string, string[]>> {
  return getCached(`authz:org-role-permissions:${organizationId}`, ROLE_CACHE_TTL_MS, async () => {
    const roles = await getWorkOS().authorization.listOrganizationRoles(organizationId)
    return Object.fromEntries(roles.data.map((role) => [role.slug, [...role.permissions]]))
  })
}

export async function lookupRolePermissions(organizationId: string, roles: readonly string[]): Promise<ReadonlySet<string>> {
  if (roles.length === 0) return new Set()
  const map = await rolePermissionMap(organizationId)
  return new Set(roles.flatMap((role) => map[role] ?? []))
}

export async function rolePermissions(organizationId: string, roles: readonly string[]): Promise<ReadonlySet<string>> {
  try {
    return await lookupRolePermissions(organizationId, roles)
  } catch (error) {
    console.warn(`[authz] role lookup failed for ${organizationId}:`, error)
    return new Set()
  }
}

export async function rolesHoldPermission(
  organizationId: string,
  roles: readonly string[],
  permission: string,
  options: { strict?: boolean } = {}
): Promise<boolean> {
  const held = await (options.strict ? lookupRolePermissions : rolePermissions)(organizationId, roles)
  return held.has(permission)
}
