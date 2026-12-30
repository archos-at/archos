import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { isFileServerEnabled } from '@/lib/authz/feature-flags'
import { isOrgAdmin } from '@/lib/authz/organizations'
import { linksOfOffice } from './link-repository'
import { currentOffer } from './release'
import { isConnected, listServers, openLinks } from './server-repository'

/** The next step with the office's server that only an administrator can take. */
export type FileServerStep = { step: 'connect' } | { step: 'link'; serverId: string; serverName: string }

export async function nextFileServerStep(session: AuthorizedSession, now = new Date()): Promise<FileServerStep | null> {
  if (!isFileServerEnabled(session) || !isOrgAdmin(session)) return null
  const { organizationId } = session
  const servers = await listServers(organizationId)
  if (servers.length === 0) {
    const [{ installers, containerImage }, links] = await Promise.all([currentOffer(), openLinks(organizationId, now)])
    return links.length === 0 && (installers.length > 0 || containerImage !== null) ? { step: 'connect' } : null
  }
  const linked = new Set((await linksOfOffice(organizationId)).map(({ serverId }) => serverId))
  const waiting = servers.find((server) => isConnected(server, now) && !linked.has(server.id))
  return waiting ? { step: 'link', serverId: waiting.id, serverName: waiting.name } : null
}
