import 'server-only'
import { recordAuditEvent } from '@/lib/audit/service'
import type { AuthorizedSession } from '@/lib/auth/types'
import { restartUnpausedCopying } from '@/lib/cad/states/state-repository'
import { findOrganization } from './repository'
import { writeDedicatedOrgSetting } from './service'

export const MODEL_SHARING_SETTING = 'modelSharing'

export async function modelSharingOn(organizationId: string): Promise<boolean> {
  const row = await findOrganization(organizationId)
  return ((row?.settings ?? {}) as Record<string, unknown>)[MODEL_SHARING_SETTING] !== false
}

export async function saveModelSharing(session: AuthorizedSession, on: boolean, request: Request): Promise<boolean> {
  const previous = await modelSharingOn(session.organizationId)
  await writeDedicatedOrgSetting(session.organizationId, MODEL_SHARING_SETTING, on)
  if (on && !previous) await restartUnpausedCopying(session.organizationId, new Date())
  await recordAuditEvent({
    organizationId: session.organizationId,
    actor: { userId: session.userId, email: session.email },
    action: 'org.model_sharing.updated',
    targetType: 'organization',
    targetId: session.organizationId,
    metadata: { on: String(on), previous: String(previous) },
    request,
  })
  return on
}
