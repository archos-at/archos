import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { FileServer } from '@/lib/db/schema/file-servers'
import { documentDisplayName } from '@/lib/documents/display-name'
import { listProjects } from '@/lib/projects/service'
import { resolvePeople } from '@/lib/sharing/directory'
import { inPool } from '@/lib/utils/in-pool'
import { documentsSeen } from './in-project'
import { latestCopiesFrom } from './kept-repository'
import type { ServerCopied, ServerCopies } from './wire'

const LISTED_AT_MOST = 500
const PROJECTS_AT_ONCE = 6

/** What of this server lies in the office's projects. Only documents this person finds there themselves are named. */
export async function copiesInSight(session: AuthorizedSession, server: FileServer): Promise<ServerCopies> {
  const copied = await latestCopiesFrom(session.organizationId, server.id)
  if (copied.length === 0) return { copies: [], complete: true }
  const projects = new Map((await listProjects(session)).map(({ id, name }) => [id, name]))
  const perProject = [...Map.groupBy(copied.filter(({ projectId }) => projects.has(projectId)), ({ projectId }) => projectId)]
  const seen = new Map((await inPool(perProject, PROJECTS_AT_ONCE, async ([projectId, some]) => [...(await documentsSeen(session, projectId, some.map(({ documentId }) => documentId)))])).flat())
  const people = await resolvePeople(session.organizationId, [...new Set(copied.map(({ keptBy }) => keptBy))])
  const copies = copied.flatMap(({ documentId, projectId, path, keptBy, keptAt }): ServerCopied[] => {
    const document = seen.get(documentId)
    if (!document) return []
    return [{ documentId, name: documentDisplayName(document), projectId, projectName: projects.get(projectId) ?? '', path, copiedBy: people.get(keptBy)?.name ?? null, copiedAt: keptAt.toISOString() }]
  })
  return { copies: copies.slice(0, LISTED_AT_MOST), complete: copies.length <= LISTED_AT_MOST }
}
