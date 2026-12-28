import 'server-only'
import { ApiError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { Document } from '@/lib/db/schema/documents'
import type { FileServerKeptFile } from '@/lib/db/schema/file-servers'
import { originOf, pathKeyOf } from './kept-repository'
import { folded, mountPath, spelled } from './mount'
import { mountedFor } from './reach'
import type { ServerOrigin } from './wire'

/** The way to a filed file through the folders linked to its project now. Null for who may not look there, and once its folder is not linked any more. */
async function placeNow(session: AuthorizedSession, { projectId, path, pathKey }: FileServerKeptFile): Promise<string | null> {
  const mounted = await mountedFor(session, projectId).catch((error: unknown) => {
    if (error instanceof ApiError) return []
    throw error
  })
  const within = mounted.find(({ server, folder }) => pathKeyOf(server, path) === pathKey && folded(path).startsWith(`${folded(folder)}/`))
  return within ? mountPath(within.name, spelled(path).slice(spelled(within.folder).length + 1)) : null
}

/** Where on the office’s server a document of the project came from, or null for one that did not. */
export async function serverOriginOf(session: AuthorizedSession, { id, projectId }: Pick<Document, 'id' | 'projectId'>): Promise<ServerOrigin | null> {
  const kept = await originOf(session.organizationId, id)
  if (!kept) return null
  return {
    serverName: kept.serverName,
    path: kept.path,
    at: kept.projectId === projectId ? await placeNow(session, kept) : null,
    modified: kept.modifiedAt.toISOString(),
    keptAt: kept.keptAt.toISOString(),
    keptBy: kept.keptBy,
    versionId: kept.versionId,
  }
}
