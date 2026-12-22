import 'server-only'
import { recordAuditEvent } from '@/lib/audit/service'
import type { AuthorizedSession } from '@/lib/auth/types'
import { findOrganization } from './repository'
import { writeDedicatedOrgSetting } from './service'

export const WORK_WITHOUT_ASKING_SETTING = 'workWithoutAsking'

export async function workWithoutAskingOn(organizationId: string): Promise<boolean> {
  const row = await findOrganization(organizationId)
  return ((row?.settings ?? {}) as Record<string, unknown>)[WORK_WITHOUT_ASKING_SETTING] !== false
}

export async function saveWorkWithoutAsking(session: AuthorizedSession, on: boolean, request: Request): Promise<boolean> {
  const previous = await workWithoutAskingOn(session.organizationId)
  await writeDedicatedOrgSetting(session.organizationId, WORK_WITHOUT_ASKING_SETTING, on)
  await recordAuditEvent({
    organizationId: session.organizationId,
    actor: { userId: session.userId, email: session.email },
    action: 'org.work_without_asking.updated',
    targetType: 'organization',
    targetId: session.organizationId,
    metadata: { on: String(on), previous: String(previous) },
    request,
  })
  return on
}
