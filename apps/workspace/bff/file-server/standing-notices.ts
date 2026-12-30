import 'server-only'
import { and, eq, exists, gt, isNotNull, lt } from 'drizzle-orm'
import { bestEffortInBackground } from '@/lib/best-effort'
import { ORG_PERMISSIONS } from '@/lib/authz/permissions'
import { getDb } from '@/lib/db'
import { fileServerLinks, fileServers, type FileServer } from '@/lib/db/schema/file-servers'
import type { InboxItemType } from '@/lib/db/schema/inbox'
import { withPlatformAccess, withTenant } from '@/lib/db/tenant-context'
import { bestEffortInbox } from '@/lib/inbox/best-effort'
import { inboxGroupKey } from '@/lib/inbox/registry'
import { findRaisedInboxGroupKeys } from '@/lib/inbox/repository'
import { emitInboxItems, resolveInboxItemsAnchoredUnder } from '@/lib/inbox/service'
import { activeMembersHolding } from '@/lib/organizations/members-holding'
import type { ReadingProgress } from './wire'

const AWAY = 'file_server.away' as const
const READ_THROUGH = 'file_server.read_through' as const

const HOUR_MS = 3_600_000
/** A restart or a night with the server off is no news until somebody needs its files. */
const MISSED_AFTER_MS = 3 * HOUR_MS
const TOLD_AFTER_MS = 24 * HOUR_MS
const OLD_NEWS_AFTER_MS = 30 * 24 * HOUR_MS

const outageOf = ({ id, lastSeenAt }: FileServer): string => `${id}:${lastSeenAt.toISOString()}`

async function tellOnce({ organizationId, name }: FileServer, type: InboxItemType, anchorId: string, recipients: readonly string[]): Promise<number> {
  const groupKey = inboxGroupKey(type, 'organization', organizationId, anchorId)
  const raised = await findRaisedInboxGroupKeys(organizationId, recipients.map((recipientUserId) => ({ recipientUserId, groupKey })))
  const untold = recipients.filter((recipientUserId) => !raised.has(`${recipientUserId}\n${groupKey}`))
  if (untold.length === 0) return 0
  return emitInboxItems(
    untold.map((recipientUserId) => ({
      organizationId,
      recipientUserId,
      type,
      resourceType: 'organization' as const,
      resourceId: organizationId,
      anchorId,
      actorUserId: null,
      groupKey,
      payload: { subject: name, excerpt: null },
    }))
  )
}

const tellOfOutage = (server: FileServer): Promise<void> =>
  withTenant({ organizationId: server.organizationId }, () =>
    bestEffortInbox('that a file server is away', server.organizationId, async () =>
      tellOnce(server, AWAY, outageOf(server), await activeMembersHolding(server.organizationId, ORG_PERMISSIONS.settingsManage))
    )
  )

const missed = new Map<string, string>()

/** Somebody works in a project whose files lie on a server that has been away for hours. Each replica asks once an outage. */
export function serversMissed(servers: readonly FileServer[], now = new Date()): void {
  for (const server of servers) {
    if (server.credentialSelector === null) continue
    const awayFor = now.getTime() - server.lastSeenAt.getTime()
    if (awayFor < MISSED_AFTER_MS || awayFor > OLD_NEWS_AFTER_MS || missed.get(server.id) === outageOf(server)) continue
    missed.set(server.id, outageOf(server))
    bestEffortInBackground('telling that a file server is away', () => tellOfOutage(server))
  }
}

export async function sweepOutages(now: Date): Promise<void> {
  const away = await withPlatformAccess('file server outages: lists the servers of every office that projects depend on and that have not answered for a day; each is told of inside its own office', () =>
    getDb()
      .select()
      .from(fileServers)
      .where(
        and(
          isNotNull(fileServers.credentialSelector),
          lt(fileServers.lastSeenAt, new Date(now.getTime() - TOLD_AFTER_MS)),
          gt(fileServers.lastSeenAt, new Date(now.getTime() - OLD_NEWS_AFTER_MS)),
          exists(
            getDb()
              .select({ serverId: fileServerLinks.serverId })
              .from(fileServerLinks)
              .where(and(eq(fileServerLinks.serverId, fileServers.id), eq(fileServerLinks.organizationId, fileServers.organizationId)))
          )
        )
      )
  )
  for (const server of away) await tellOfOutage(server)
}

export const outageOver = ({ id, organizationId }: Pick<FileServer, 'id' | 'organizationId'>): Promise<void> =>
  bestEffortInbox('that a file server is back', organizationId, () => resolveInboxItemsAnchoredUnder({ organizationId, types: [AWAY], anchorPrefix: `${id}:` }))

const readThrough = (reading: ReadingProgress | null): boolean => reading !== null && reading.files > 0 && reading.waiting === 0

/** Files that come later are read in passing: only the first time through is told, to whoever connected the server. */
export async function tellWhenReadThrough(before: FileServer, after: FileServer, now: Date): Promise<void> {
  if (readThrough(before.reading) || !readThrough(after.reading)) return
  if (now.getTime() - after.connectedAt.getTime() > OLD_NEWS_AFTER_MS) return
  await bestEffortInbox('that a file server is read through', after.organizationId, () =>
    tellOnce(after, READ_THROUGH, `${after.id}:${after.connectedAt.toISOString()}`, [after.connectedBy])
  )
}
