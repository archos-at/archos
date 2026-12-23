import 'server-only'
import { recordAuditEvent } from '@/lib/audit/service'
import type { AuthorizedSession } from '@/lib/auth/types'
import { findOrganization } from './repository'
import { writeDedicatedOrgSetting } from './service'

export const MEMBER_CONNECTORS_FORBIDDEN_SETTING = 'memberConnectorsForbidden'

export async function memberConnectorsAllowed(organizationId: string): Promise<boolean> {
  const row = await findOrganization(organizationId)
  const settings = (row?.settings ?? {}) as Record<string, unknown>
  return settings[MEMBER_CONNECTORS_FORBIDDEN_SETTING] !== true
}

export async function saveMemberConnectorsAllowed(session: AuthorizedSession, allowed: boolean, request: Request): Promise<boolean> {
  const previous = await memberConnectorsAllowed(session.organizationId)
  await writeDedicatedOrgSetting(session.organizationId, MEMBER_CONNECTORS_FORBIDDEN_SETTING, !allowed)
  await recordAuditEvent({
    organizationId: session.organizationId,
    actor: { userId: session.userId, email: session.email },
    action: 'org.connectors.updated',
    targetType: 'organization',
    targetId: session.organizationId,
    metadata: { allowed: String(allowed), previous: String(previous) },
    request,
  })
  return allowed
}
