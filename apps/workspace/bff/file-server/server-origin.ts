import 'server-only'
import { originOf } from './kept-repository'
import type { ServerOrigin } from './wire'

/** Where on the office’s server a document of the project came from, or null for one that did not. */
export async function serverOriginOf(organizationId: string, documentId: string): Promise<ServerOrigin | null> {
  const kept = await originOf(organizationId, documentId)
  return kept && { serverName: kept.serverName, path: kept.path, modified: kept.modifiedAt.toISOString(), keptAt: kept.keptAt.toISOString(), keptBy: kept.keptBy, versionId: kept.versionId }
}
