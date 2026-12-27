import 'server-only'
import { ForbiddenError, NotFoundError } from '@/lib/api/errors'
import type { UserSession } from '@/lib/auth/types'
import { findPermissionSpec, type PermissionTier } from './catalog'
import {
  hasPermission,
  type AnyPermission,
  type KnownPermission,
  type PlatformPermission,
  type ProjectPermission,
} from './permissions'
import { hasPlatformPermission } from './platform'
import { requireProjectAccess } from './projects'
import { isProjectClosedError } from '@/lib/projects/project-status'
import type { AuthorizedSession } from '@/lib/auth/types'

export type AuthzResource = { readonly type: 'project'; readonly id: string }

function asAuthorized(session: UserSession): AuthorizedSession | null {
  const { organizationId, organizationMembershipId, role } = session
  if (!organizationId || !organizationMembershipId) return null
  return { ...session, organizationId, organizationMembershipId, role: role ?? '' }
}

function tierOf(permission: AnyPermission): PermissionTier {
  const spec = findPermissionSpec(permission)
  if (!spec) {
    throw new Error(`[authz] permission "${permission}" is not in the catalog`)
  }
  return spec.tier
}

async function holdsOnProject(
  session: UserSession,
  permission: ProjectPermission,
  resource: AuthzResource
): Promise<boolean> {
  const authorized = asAuthorized(session)
  if (!authorized) return false
  try {
    await requireProjectAccess(authorized, resource.id, permission)
    return true
  } catch (error) {
    if (isProjectClosedError(error) || error instanceof NotFoundError) return false
    throw error
  }
}

export async function can(
  session: UserSession | null,
  permission: AnyPermission,
  resource?: AuthzResource
): Promise<boolean> {
  const tier = tierOf(permission)
  if (!session) return false

  if (tier === 'platform') return hasPlatformPermission(session, permission as PlatformPermission)
  if (tier === 'org') return hasPermission(session, permission as KnownPermission)

  if (tier !== 'project') {
    throw new Error(`[authz] permission "${permission}" is ${tier}-tier, which this module does not decide`)
  }
  if (!resource) {
    throw new Error(`[authz] permission "${permission}" is project-tier and requires a resource`)
  }
  return holdsOnProject(session, permission as ProjectPermission, resource)
}

export async function authorize(
  session: UserSession | null,
  permission: AnyPermission,
  resource?: AuthzResource
): Promise<void> {
  if (await can(session, permission, resource)) return
  const tier = tierOf(permission)
  if (tier === 'org' || tier === 'platform') throw new ForbiddenError()
  throw new NotFoundError()
}
