import 'server-only'
import { z } from 'zod'
import { recordAuditEvent } from '@/lib/audit/service'
import { resolvePerson } from '@/lib/auth/person'
import type { AuthorizedSession } from '@/lib/auth/types'
import { settingsOf } from '@/lib/organizations/model-sharing'
import { writeDedicatedOrgSettings } from '@/lib/organizations/service'
import { CAD_TELEMETRY, type CadOfficeReports, type CadOfficeReportsStanding, type CadTelemetry } from './machine-telemetry'

export const OFFICE_REPORTS_SETTING = 'cadReports'
export const REPORTS_UNCHOSEN: CadTelemetry = 'on'

const storedSchema = z.object({ level: z.enum(CAD_TELEMETRY), at: z.iso.datetime({ offset: true }), by: z.string().min(1) })

const storedOf = (settings: Record<string, unknown>) => storedSchema.safeParse(settings[OFFICE_REPORTS_SETTING]).data ?? null

/** What the office lets its computers report; everything its IT allows while the office never chose. */
export async function officeReports(organizationId: string): Promise<CadTelemetry> {
  return storedOf(await settingsOf(organizationId))?.level ?? REPORTS_UNCHOSEN
}

export async function officeReportsStanding(organizationId: string): Promise<CadOfficeReportsStanding> {
  const stored = storedOf(await settingsOf(organizationId))
  const person = stored ? await resolvePerson(organizationId, stored.by).catch(() => null) : null
  return { level: stored?.level ?? REPORTS_UNCHOSEN, set: stored ? { chosenAt: stored.at, by: person?.name ?? null } : null }
}

export async function saveOfficeReports(session: AuthorizedSession, { level }: CadOfficeReports, request: Request, now = new Date()): Promise<void> {
  const previous = await officeReports(session.organizationId)
  await writeDedicatedOrgSettings(session.organizationId, {
    [OFFICE_REPORTS_SETTING]: storedSchema.parse({ level, at: now.toISOString(), by: session.userId }),
  })
  await recordAuditEvent({
    organizationId: session.organizationId,
    actor: { userId: session.userId, email: session.email },
    action: 'org.cad_reports.updated',
    targetType: 'organization',
    targetId: session.organizationId,
    metadata: { level, previous },
    request,
  })
}
