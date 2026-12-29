import 'server-only'

import type { ServerPlace } from '@/features/file-server'
import type { AuthorizedSession } from '@/lib/auth/types'
import { isFileServerEnabled } from '@/lib/authz/feature-flags'
import { can } from '@/lib/authz/decide'
import { isOrgAdmin } from '@/lib/authz/organizations'
import { listFileServers } from '@/lib/file-server/connection-service'
import { linkedFolders } from '@/lib/file-server/service'

/** What a project's pages say about the office's own server; null where it is not offered. */
export async function serverPlaceOf(session: AuthorizedSession, projectId: string): Promise<ServerPlace | null> {
  if (!isFileServerEnabled(session)) return null
  const mayLink = isOrgAdmin(session)
  const [folders, office, mayKeep] = await Promise.all([
    linkedFolders(session, projectId),
    mayLink ? listFileServers(session) : null,
    can(session, 'project:documents:write', { type: 'project', id: projectId }),
  ])
  return { folders, mayLink, mayKeep, serverName: office?.servers[0]?.name ?? null }
}
