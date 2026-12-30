import 'server-only'
import { and, eq, inArray } from 'drizzle-orm'
import { ApiError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { isFileServerEnabled } from '@/lib/authz/feature-flags'
import { requireProjectAccess } from '@/lib/authz/projects'
import { getDb } from '@/lib/db'
import { fileServerLinks } from '@/lib/db/schema/file-servers'
import type { Project } from '@/lib/db/schema/projects'
import { withTenant } from '@/lib/db/tenant-context'
import { isProjectClosed } from '@/lib/projects/project-status'
import { listProjects } from '@/lib/projects/service'
import { wordsMissingIn } from '@/shared/utils/every-word'
import { inPool } from '@/lib/utils/in-pool'
import { browseServer } from './browse'
import { requireFileServer } from './reach'
import type { InProject, OfficeSearchRequest, OfficeServerAnswer, OfficeServerHit, UnsearchedProject } from './wire'

type Named = Pick<Project, 'id' | 'name' | 'status'>

const PROJECTS_AT_ONCE = 6
const LONGEST_MS = 12_000
const WORTH_ASKING_MS = 500

/** A closed project opens its files to the whole office, not the server behind it. */
async function sees(session: AuthorizedSession, project: Named): Promise<boolean> {
  if (!isProjectClosed(project)) return true
  try {
    return !(await requireProjectAccess(session, project.id, 'project:view')).readsBecauseClosed
  } catch (error) {
    if (error instanceof ApiError) return false
    throw error
  }
}

/** Of the projects this person may open, those with folders on the office’s server that they see too. */
export async function projectsOnServer<Some extends Named>(session: AuthorizedSession, open: readonly Some[]): Promise<Some[]> {
  if (!isFileServerEnabled(session) || open.length === 0) return []
  const { organizationId } = session
  const linked = await withTenant({ organizationId }, () =>
    getDb()
      .selectDistinct({ projectId: fileServerLinks.projectId })
      .from(fileServerLinks)
      .where(and(eq(fileServerLinks.organizationId, organizationId), inArray(fileServerLinks.projectId, open.map(({ id }) => id))))
  )
  const ids = new Set(linked.map(({ projectId }) => projectId))
  const there = open.filter(({ id }) => ids.has(id))
  const seen = await Promise.all(there.map((project) => sees(session, project)))
  return there.filter((_, at) => seen[at])
}

const AWAY: ReadonlySet<unknown> = new Set(['server_away', 'folder_unreachable', 'folder_not_shared', 'folder_gone', 'disconnected'])

function whyNot(error: ApiError): UnsearchedProject['because'] {
  const reason = (error.details as { reason?: unknown } | undefined)?.reason
  return AWAY.has(reason) ? 'away' : 'late'
}

/** Every word stands in the file’s name or in its project’s. A project’s name alone finds only files that are called so too. */
function wordsForFiles(text: string, { name }: Named): string {
  const rest = wordsMissingIn([name], text)
  return rest.length > 0 ? rest.join(' ') : text
}

interface Listed {
  entries: { path: string; size?: number; modified?: string; in_project?: InProject }[]
  total: number
  not_answered?: unknown[]
}

/** Files by name in every project of this person that has folders on the office’s server, asked project by project with the access each one has. */
export async function searchOfficeServer(session: AuthorizedSession, { text, projectIds, limit }: OfficeSearchRequest, signal?: AbortSignal): Promise<OfficeServerAnswer> {
  requireFileServer(session)
  const wanted = projectIds && new Set(projectIds)
  const projects = await projectsOnServer(session, (await listProjects(session)).filter(({ id }) => !wanted || wanted.has(id)))
  const until = Date.now() + LONGEST_MS
  const asked = await inPool(projects, PROJECTS_AT_ONCE, async (project): Promise<{ hits: OfficeServerHit[]; total: number; unsearched: UnsearchedProject[] }> => {
    const { id: projectId, name: projectName } = project
    const nothing = (because: UnsearchedProject['because']) => ({ hits: [], total: 0, unsearched: [{ projectId, projectName, because }] })
    const left = until - Date.now()
    if (left < WORTH_ASKING_MS || signal?.aborted) return nothing('late')
    try {
      const { entries, total, not_answered } = (await browseServer(session, projectId, { how: 'list', name_contains: wordsForFiles(text, project), depth: 20, sort: 'newest', limit }, signal, left)) as unknown as Listed
      const hits = entries.map(({ path, size, modified, in_project }) => ({ projectId, projectName, path, size, modified, in_project }))
      return { hits, total, unsearched: not_answered ? nothing('away').unsearched : [] }
    } catch (error) {
      if (error instanceof ApiError) return nothing(whyNot(error))
      throw error
    }
  })
  return {
    projects: projects.length,
    hits: asked.flatMap(({ hits }) => hits).toSorted((one, other) => (other.modified ?? '').localeCompare(one.modified ?? '')).slice(0, limit),
    total: asked.reduce((sum, { total }) => sum + total, 0),
    unsearched: asked.flatMap(({ unsearched }) => unsearched),
  }
}
