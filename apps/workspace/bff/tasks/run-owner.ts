import 'server-only'
import { CHAT_PERMISSIONS } from '@/lib/authz/chat'
import { lookupSubjectMembership, userHoldsProjectPermissionStrict } from '@/lib/authz/project-membership'
import { RUN_REFUSED_BECAUSE } from './run-refusals'

interface Owned {
  organizationId: string
  projectId: string
  requesterUserId: string
}

export type OwnerGone = typeof RUN_REFUSED_BECAUSE.requesterLeft | typeof RUN_REFUSED_BECAUSE.requesterLeftProject

/** Why an automation no longer runs for the person it belongs to. Throws when that cannot be read. */
export async function ownerGone({ organizationId, projectId, requesterUserId }: Owned): Promise<OwnerGone | null> {
  const membership = await lookupSubjectMembership(organizationId, requesterUserId)
  if (!membership?.role) return RUN_REFUSED_BECAUSE.requesterLeft
  for (const permission of CHAT_PERMISSIONS) {
    if (await userHoldsProjectPermissionStrict({ organizationId }, projectId, requesterUserId, permission)) return null
  }
  return RUN_REFUSED_BECAUSE.requesterLeftProject
}

export async function ownersGone(organizationId: string, projectId: string, userIds: readonly string[]): Promise<Set<string>> {
  const gone = await Promise.all(
    [...new Set(userIds)].map(async (requesterUserId) =>
      (await ownerGone({ organizationId, projectId, requesterUserId }).catch(() => null)) ? requesterUserId : null,
    ),
  )
  return new Set(gone.filter((userId): userId is string => userId !== null))
}
