import 'server-only'
import { z } from 'zod'
import { recordAuditEvent } from '@/lib/audit/service'
import type { AuthorizedSession } from '@/lib/auth/types'
import { restartUnpausedCopying } from '@/lib/cad/states/state-repository'
import { findOrganization } from './repository'
import { writeDedicatedOrgSettings } from './service'

export const MODEL_SHARING_SETTING = 'modelSharing'
export const MODEL_SHARING_CHOICE_SETTING = 'modelSharingChoice'

export const modelSharingChoiceRecord = z.object({ at: z.iso.datetime({ offset: true }), by: z.string().min(1) })

export const settingsOf = async (organizationId: string): Promise<Record<string, unknown>> =>
  ((await findOrganization(organizationId))?.settings ?? {}) as Record<string, unknown>

export async function modelSharingOn(organizationId: string): Promise<boolean> {
  return (await settingsOf(organizationId))[MODEL_SHARING_SETTING] !== false
}

export async function saveModelSharing(session: AuthorizedSession, on: boolean, request: Request, now = new Date()): Promise<boolean> {
  const previous = await modelSharingOn(session.organizationId)
  await writeDedicatedOrgSettings(session.organizationId, {
    [MODEL_SHARING_SETTING]: on,
    [MODEL_SHARING_CHOICE_SETTING]: modelSharingChoiceRecord.parse({ at: now.toISOString(), by: session.userId }),
  })
  if (on && !previous) await restartUnpausedCopying(session.organizationId, now)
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
