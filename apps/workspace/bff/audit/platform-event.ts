import 'server-only'
import { getPlatformOrganizationId } from '@/lib/authz/platform'
import { auditLogsEnabled, recordAuditEvent, recordAuditEventOrThrow, type AuditEventInput } from './service'

type WithoutOrganization<TEvent> = TEvent extends unknown ? Omit<TEvent, 'organizationId'> : never

export async function recordPlatformAuditEvent(event: WithoutOrganization<AuditEventInput>): Promise<void> {
  const organizationId = await getPlatformOrganizationId()
  if (!organizationId) {
    console.error(`[Audit] ${event.action} was not recorded: the platform organization did not resolve`)
    return
  }
  await recordAuditEvent({ ...event, organizationId })
}

export async function recordPlatformAuditEventOrThrow(event: WithoutOrganization<AuditEventInput>): Promise<void> {
  if (!auditLogsEnabled()) return
  const organizationId = await getPlatformOrganizationId()
  if (!organizationId) throw new Error(`${event.action} was not recorded: the platform organization did not resolve`)
  await recordAuditEventOrThrow({ ...event, organizationId })
}
