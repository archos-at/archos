import 'server-only'
import { z } from 'zod'
import { recordAuditEvent } from '@/lib/audit/service'
import { resolvePerson } from '@/lib/auth/person'
import type { AuthorizedSession } from '@/lib/auth/types'
import { settingsOf } from '@/lib/organizations/model-sharing'
import { writeDedicatedOrgSettings } from '@/lib/organizations/service'
import { currentRelease } from './release'
import { releaseRules } from './release-rules'
import { cadOfficeUpdatesSchema, type CadOfficeUpdates, type CadOfficeUpdatesStanding } from './update-wire'

export const OFFICE_UPDATES_SETTING = 'cadUpdates'
export const AT_ONCE: CadOfficeUpdates = { mode: 'automatic' }

const storedSchema = z.object({ choice: cadOfficeUpdatesSchema, at: z.iso.datetime({ offset: true }), by: z.string().min(1) })

const storedOf = (settings: Record<string, unknown>) => storedSchema.safeParse(settings[OFFICE_UPDATES_SETTING]).data ?? null

/** When the office's computers take a new version; as soon as it is out while the office never chose. */
export async function officeUpdates(organizationId: string): Promise<CadOfficeUpdates> {
  return storedOf(await settingsOf(organizationId))?.choice ?? AT_ONCE
}

export async function officeUpdatesStanding(organizationId: string): Promise<CadOfficeUpdatesStanding> {
  const [stored, release, rules] = await Promise.all([settingsOf(organizationId).then(storedOf), currentRelease(), releaseRules()])
  const person = stored ? await resolvePerson(organizationId, stored.by).catch(() => null) : null
  const version = release?.manifest.version
  return {
    choice: stored?.choice ?? AT_ONCE,
    set: stored ? { chosenAt: stored.at, by: person?.name ?? null } : null,
    newest: release && version ? { version, publishedAt: release.manifest.publishedAt, withdrawn: rules.withdrawn.includes(version) } : null,
  }
}

const withoutEmptyFirst = (choice: CadOfficeUpdates): CadOfficeUpdates => {
  if (choice.mode === 'automatic' || (choice.first?.length ?? 0) > 0) return choice
  const { first: _none, ...rest } = choice
  return rest
}

export async function saveOfficeUpdates(session: AuthorizedSession, asked: CadOfficeUpdates, request: Request, now = new Date()): Promise<void> {
  const choice = withoutEmptyFirst(asked)
  const previous = await officeUpdates(session.organizationId)
  await writeDedicatedOrgSettings(session.organizationId, {
    [OFFICE_UPDATES_SETTING]: storedSchema.parse({ choice, at: now.toISOString(), by: session.userId }),
  })
  await recordAuditEvent({
    organizationId: session.organizationId,
    actor: { userId: session.userId, email: session.email },
    action: 'org.cad_updates.updated',
    targetType: 'organization',
    targetId: session.organizationId,
    metadata: {
      mode: choice.mode,
      previous: previous.mode,
      delayDays: choice.mode === 'delayed' ? choice.delayDays : 0,
      approvedVersion: (choice.mode === 'manual' && choice.approvedVersion) || '',
      firstComputers: choice.mode === 'automatic' ? 0 : (choice.first?.length ?? 0),
    },
    request,
  })
}
