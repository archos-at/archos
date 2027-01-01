import 'server-only'
import { NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { isCollaborationEnabled, isFileServerEnabled } from '@/lib/authz/feature-flags'
import { requireProjectAccess } from '@/lib/authz/projects'
import { bestEffort } from '@/lib/best-effort'
import { writingSpanInProject } from '@/lib/conversations/repository'
import { documentTitle } from '@/lib/documents/display-name'
import { listProjectDocuments } from '@/lib/documents/repository'
import { loadRevisionLinks } from '@/lib/documents/revision-links-loader'
import { browseServer } from '@/lib/file-server/browse'
import { folderRequestOf } from '@/lib/file-server/folder-request'
import { mayBeCopyOf } from '@/lib/file-server/next-index'
import { foldersFor } from '@/lib/file-server/reach'
import { resolvePeople } from '@/lib/sharing/directory'
import { serverHref } from '@/shared/navigation/server-href'
import { projectOverviewReader } from './overview-reader'
import type { BriefedFile, ProjectBriefing } from './project-briefing-types'
import { loadProjectTeam } from './project-team'
import { findProjectInOrg } from './repository'

const DAY_MS = 24 * 60 * 60 * 1000
const AWAY_MS = 14 * DAY_MS
const NEW_HERE_MS = 7 * DAY_MS
const NAMED = 3
const READ = 12
const SERVER_ANSWERS_WITHIN_MS = 3000

/** A person who has written in a project for more than a week, and lately, knows where it stands. */
export async function needsBriefing(session: AuthorizedSession, projectId: string, now: Date = new Date()): Promise<boolean> {
  await requireProjectAccess(session, projectId, 'project:view')
  const wrote = await writingSpanInProject(session.organizationId, session.userId, projectId)
  return wrote === null || now.getTime() - wrote.first.getTime() < NEW_HERE_MS || now.getTime() - wrote.last.getTime() > AWAY_MS
}

async function whomToAsk({ organizationId, userId }: AuthorizedSession, projectId: string): Promise<Pick<Extract<ProjectBriefing, { kind: 'ask' }>, 'toAsk' | 'areLeads'>> {
  const others = ((await loadProjectTeam(projectId, organizationId)) ?? []).filter((member) => member.userId !== userId)
  const leads = others.filter((member) => member.leads)
  const named = (leads.length > 0 ? leads : others).slice(0, NAMED)
  const people = await resolvePeople(organizationId, named.map((member) => member.userId))
  return { toAsk: named.map((member) => ({ userId: member.userId, name: member.name, email: people.get(member.userId)?.email ?? null })), areLeads: leads.length > 0 }
}

async function documentsOfOthers(session: AuthorizedSession, projectId: string): Promise<{ files: BriefedFile[]; anyFiled: boolean }> {
  const sees = await projectOverviewReader(session, projectId)
  const rows = await listProjectDocuments(projectId, session.organizationId, { ...sees, limit: READ })
  const revisions = rows.length > 0 ? await loadRevisionLinks(session, rows, sees.reader) : new Map()
  const files = rows
    .filter((row) => row.createdBy !== session.userId && !revisions.get(row.id)?.supersededBy)
    .map((row) => ({ name: documentTitle(row), href: `/app/projects/${encodeURIComponent(projectId)}/files?doc=${encodeURIComponent(row.id)}`, at: row.createdAt.toISOString() }))
  return { files, anyFiled: rows.length > 0 }
}

async function filesOnServer(session: AuthorizedSession, projectId: string): Promise<BriefedFile[]> {
  if (!isFileServerEnabled(session) || (await foldersFor(session, projectId)).length === 0) return []
  const { entries } = await browseServer(session, projectId, { how: 'list', depth: 20, sort: 'newest', limit: READ }, undefined, SERVER_ANSWERS_WITHIN_MS)
  return (entries as { path: string; modified?: string }[]).map(({ path, modified }) => ({ name: path.slice(path.lastIndexOf('/') + 1), href: serverHref(projectId, path), at: modified ?? null }))
}

/** The newest first, and of a file that lies in several places or under several names only one. */
export function newestOnce(files: readonly BriefedFile[]): BriefedFile[] {
  const newest = files.toSorted((one, other) => (other.at ?? '').localeCompare(one.at ?? ''))
  return newest.filter((file, at) => !newest.slice(0, at).some(({ name }) => mayBeCopyOf(name, file.name))).slice(0, NAMED)
}

/** The files to begin with; where there are none, the one step that gets the reader further. Null where there is nothing to say. */
export async function getProjectBriefing(session: AuthorizedSession, projectId: string): Promise<ProjectBriefing | null> {
  await requireProjectAccess(session, projectId, 'project:view')
  const [documents, server] = await Promise.all([
    bestEffort('newest documents of a project', () => documentsOfOthers(session, projectId)),
    bestEffort('newest files on the server', () => filesOnServer(session, projectId)),
  ])
  const files = newestOnce([...(documents?.files ?? []), ...(server ?? [])])
  if (files.length > 0) return { kind: 'files', files }
  if (!documents || !server || documents.anyFiled) return null
  const [project, asked, folder] = await Promise.all([
    findProjectInOrg(projectId, session.organizationId),
    bestEffort('whom to ask about a project', () => whomToAsk(session, projectId)),
    isFileServerEnabled(session) ? bestEffort('the folder a project lacks', () => folderRequestOf(session, projectId)) : null,
  ])
  if (!project) throw new NotFoundError()
  if (folder) return { kind: 'folder', projectId, folder }
  if (project.createdBy === session.userId) return { kind: 'documents', projectId }
  return asked && asked.toAsk.length > 0 ? { kind: 'ask', projectName: project.name, ...asked, asksInChat: isCollaborationEnabled(session) } : null
}
