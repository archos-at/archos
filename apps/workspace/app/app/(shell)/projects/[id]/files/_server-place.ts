import 'server-only'

import type { ServerPlace } from '@/features/file-server'
import type { AuthorizedSession } from '@/lib/auth/types'
import { isFileServerEnabled } from '@/lib/authz/feature-flags'
import { isOrgAdmin } from '@/lib/authz/organizations'
import { listFileServers } from '@/lib/file-server/connection-service'
import { linkedFolders } from '@/lib/file-server/service'

/** What a project's pages say about the office's own server; null where it is not offered. */
export async function serverPlaceOf(session: AuthorizedSession, projectId: string): Promise<ServerPlace | null> {
  if (!isFileServerEnabled(session)) return null
  const mayLink = isOrgAdmin(session)
  const [folders, office] = await Promise.all([linkedFolders(session, projectId), mayLink ? listFileServers(session) : null])
  return { folders, mayLink, serverName: office?.servers[0]?.name ?? null }
}
