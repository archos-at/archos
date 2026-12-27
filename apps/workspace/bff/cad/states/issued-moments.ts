import 'server-only'
import { and, eq, inArray, isNotNull, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import type { CadModel } from '@/lib/db/schema/cad'
import { documentVersions } from '@/lib/db/schema/document-versions'
import { inboundMailParts, inboundMails } from '@/lib/db/schema/inbound-mail'
import { mailThreadEntries, mailThreadEntryAttachments } from '@/lib/db/schema/mail-thread'
import { withTenant } from '@/lib/db/tenant-context'
import { ISSUED_STATES } from '@/lib/documents/sheet-revisions-repository'
import { officeTimeZone } from '@/lib/organizations/time-zone'
import { wallTimeToInstant } from '@/lib/wall-time'

type Project = Pick<CadModel, 'organizationId' | 'projectId'>

const PLAN_OR_MODEL = String.raw`\.(pdf|dwg|dxf|dwf|plt|ifc|ifczip|pln|pla|bimx|rvt|zip)$`

const filedMails = ({ organizationId, projectId }: Project): Promise<{ at: Date }[]> =>
  getDb()
    .select({ at: mailThreadEntries.sentAt })
    .from(mailThreadEntries)
    .innerJoin(mailThreadEntryAttachments, and(eq(mailThreadEntryAttachments.entryId, mailThreadEntries.id), eq(mailThreadEntryAttachments.organizationId, organizationId)))
    .where(
      and(
        eq(mailThreadEntries.organizationId, organizationId),
        eq(mailThreadEntries.projectId, projectId),
        eq(mailThreadEntries.senderTrust, 'member_verified'),
        sql`${mailThreadEntryAttachments.filename} ~* ${PLAN_OR_MODEL}`
      )
    )

const waitingMails = ({ organizationId, projectId }: Project): Promise<{ at: Date }[]> =>
  getDb()
    .select({ at: sql`coalesce(${inboundMails.sentAt}, ${inboundMails.receivedAt})`.mapWith(inboundMails.receivedAt) })
    .from(inboundMails)
    .innerJoin(inboundMailParts, and(eq(inboundMailParts.mailId, inboundMails.id), eq(inboundMailParts.organizationId, organizationId)))
    .where(
      and(
        eq(inboundMails.organizationId, organizationId),
        eq(inboundMails.projectId, projectId),
        eq(inboundMails.senderTrust, 'member_verified'),
        eq(inboundMailParts.kind, 'attachment'),
        sql`${inboundMailParts.filename} ~* ${PLAN_OR_MODEL}`
      )
    )

const printedDays = ({ organizationId, projectId }: Project): Promise<{ day: string | null }[]> =>
  getDb()
    .selectDistinct({ day: documentVersions.titleBlockIssuedOn })
    .from(documentVersions)
    .where(
      and(
        eq(documentVersions.organizationId, organizationId),
        eq(documentVersions.projectId, projectId),
        inArray(documentVersions.state, [...ISSUED_STATES]),
        isNotNull(documentVersions.titleBlockIssuedOn)
      )
    )

/** When plans or models of a project went out: a verified member mailed them, or a sheet's title block prints that day. */
export function issuedMoments(project: Project): Promise<Date[]> {
  return withTenant({ organizationId: project.organizationId }, async () => {
    const mails = [...(await filedMails(project)), ...(await waitingMails(project))]
    const days = await printedDays(project)
    const zone = await officeTimeZone(project.organizationId)
    return [...mails.map(({ at }) => at), ...days.flatMap(({ day }) => (day ? [new Date(wallTimeToInstant(Date.parse(`${day}T23:59:59.999Z`), zone))] : []))]
  })
}
