import 'server-only'
import { getLocale } from '@/i18n/server'
import { NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { isCollaborationEnabled, isDecisionLogEnabled, isFileServerEnabled } from '@/lib/authz/feature-flags'
import { requireProjectAccess } from '@/lib/authz/projects'
import { bestEffort } from '@/lib/best-effort'
import { writingSpanInProject } from '@/lib/conversations/repository'
import { documentTitle } from '@/lib/documents/display-name'
import { listProjectDocuments } from '@/lib/documents/repository'
import { loadRevisionLinks } from '@/lib/documents/revision-links-loader'
import { browseServer } from '@/lib/file-server/browse'
import { folderRequestOf } from '@/lib/file-server/folder-request'
import { foldersFor } from '@/lib/file-server/reach'
import { decisionIdHref } from '@/lib/project-decisions/href'
import { inItsWords } from '@/lib/project-decisions/in-its-words'
import { listDecisions } from '@/lib/project-decisions/reading'
import { listDecisionsQuerySchema } from '@/lib/project-decisions/wire'
import { resolvePeople } from '@/lib/sharing/directory'
import { serverHref } from '@/shared/navigation/server-href'
import { phaseLabel } from './overview-project'
import { projectOverviewReader } from './overview-reader'
import type { BriefedFile, BriefedServer, ProjectBriefing } from './project-briefing-types'
import { loadProjectTeam } from './project-team'
import { findProjectInOrg } from './repository'

const BEGINS_CHARACTERS = 160
const WRITING_SHARE = 0.75
const DAY_MS = 24 * 60 * 60 * 1000
const AWAY_MS = 14 * DAY_MS
const NEW_HERE_MS = 7 * DAY_MS
const NAMED = 3
const DOCUMENTS_READ = 12
const SERVER_ANSWERS_WITHIN_MS = 3000

/** A person who has written in a project for more than a week, and lately, knows where it stands. */
export async function needsBriefing(session: AuthorizedSession, projectId: string, now: Date = new Date()): Promise<boolean> {
  await requireProjectAccess(session, projectId, 'project:view')
  const wrote = await writingSpanInProject(session.organizationId, session.userId, projectId)
  return wrote === null || now.getTime() - wrote.first.getTime() < NEW_HERE_MS || now.getTime() - wrote.last.getTime() > AWAY_MS
}

async function whomToAsk({ organizationId, userId }: AuthorizedSession, projectId: string): Promise<Pick<ProjectBriefing, 'toAsk' | 'areLeads'>> {
  const others = ((await loadProjectTeam(projectId, organizationId)) ?? []).filter((member) => member.userId !== userId)
  const leads = others.filter((member) => member.leads)
  const named = (leads.length > 0 ? leads : others).slice(0, NAMED)
  const people = await resolvePeople(organizationId, named.map((member) => member.userId))
  return { toAsk: named.map((member) => ({ userId: member.userId, name: member.name, email: people.get(member.userId)?.email ?? null })), areLeads: leads.length > 0 }
}

/** What others filed: a person knows what they brought in themselves. */
async function newestDocuments(session: AuthorizedSession, projectId: string): Promise<BriefedFile[] | null> {
  const sees = await projectOverviewReader(session, projectId)
  const rows = await listProjectDocuments(projectId, session.organizationId, { ...sees, limit: DOCUMENTS_READ })
  const revisions = rows.length > 0 ? await loadRevisionLinks(session, rows, sees.reader) : new Map()
  const byOthers = rows.filter((row) => row.createdBy !== session.userId)
  if (rows.length > 0 && byOthers.length === 0) return null
  return byOthers
    .filter((row) => !revisions.get(row.id)?.supersededBy)
    .slice(0, NAMED)
    .map((row) => ({ name: documentTitle(row), href: `/app/projects/${encodeURIComponent(projectId)}/files?doc=${encodeURIComponent(row.id)}`, at: row.createdAt.toISOString() }))
}

async function newestDecisions(session: AuthorizedSession, projectId: string): Promise<BriefedFile[]> {
  if (!isDecisionLogEnabled(session)) return []
  const { decisions } = await listDecisions(session, projectId, listDecisionsQuerySchema.parse({ standing: 'confirmed', limit: NAMED }))
  return decisions.map((decision) => ({ name: inItsWords(decision), href: decisionIdHref(projectId, decision.id), at: decision.decidedOn }))
}

export async function getProjectBriefing(session: AuthorizedSession, projectId: string): Promise<ProjectBriefing> {
  await requireProjectAccess(session, projectId, 'project:view')
  const [project, asked, documents, decisions, folderToAskFor] = await Promise.all([
    findProjectInOrg(projectId, session.organizationId),
    bestEffort('whom to ask about a project', () => whomToAsk(session, projectId)),
    bestEffort('newest documents of a project', () => newestDocuments(session, projectId)),
    bestEffort('newest decisions of a project', () => newestDecisions(session, projectId)),
    isFileServerEnabled(session) ? bestEffort('the folder a project lacks', () => folderRequestOf(session, projectId)) : null,
  ])
  if (!project) throw new NotFoundError()
  return { projectId, projectName: project.name, phase: phaseLabel(project, await getLocale()), toAsk: asked?.toAsk ?? [], areLeads: asked?.areLeads ?? false, documents, decisions: decisions ?? [], folderToAskFor, asksInChat: isCollaborationEnabled(session) }
}

type Read = { path: string; text?: { text: string }[] }

/** The first words of a note or an estimate; null for a drawing, whose text is dimensions and stamps. */
export function openingWords(text: string): string | null {
  const words = text.replace(/\s+/g, ' ').trim()
  const letters = words.match(/[\p{L}\s]/gu)?.length ?? 0
  if (words.length === 0 || letters / words.length < WRITING_SHARE) return null
  return words.length > BEGINS_CHARACTERS ? `${words.slice(0, words.lastIndexOf(' ', BEGINS_CHARACTERS))} …` : words
}

async function openingWordsOf(session: AuthorizedSession, projectId: string, paths: readonly string[]): Promise<Map<string, string | null>> {
  const question = { how: 'read' as const, paths: [...paths], max_characters: BEGINS_CHARACTERS * 4 * paths.length }
  const { files } = await browseServer(session, projectId, question, undefined, SERVER_ANSWERS_WITHIN_MS, 'page')
  return new Map((files as Read[]).map(({ path, text }) => [path, openingWords(text?.[0]?.text ?? '')]))
}

export async function getBriefedServer(session: AuthorizedSession, projectId: string): Promise<BriefedServer> {
  if (!isFileServerEnabled(session) || (await foldersFor(session, projectId)).length === 0) return null
  const { entries } = await browseServer(session, projectId, { how: 'list', depth: 20, sort: 'newest', limit: NAMED }, undefined, SERVER_ANSWERS_WITHIN_MS)
  const newest = entries as { path: string; modified?: string }[]
  if (newest.length === 0) return null
  const begins = await bestEffort('how the newest files on the server begin', () => openingWordsOf(session, projectId, newest.map(({ path }) => path)))
  return { files: newest.map(({ path, modified }) => ({ name: path.slice(path.lastIndexOf('/') + 1), href: serverHref(projectId, path), at: modified ?? null, begins: begins?.get(path) ?? null })) }
}
