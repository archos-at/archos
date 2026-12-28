import 'server-only'
import { NotFoundError } from '@/lib/api/errors'
import { recordAuditEvent } from '@/lib/audit/service'
import type { AuthorizedSession } from '@/lib/auth/types'
import { isOrgAdmin } from '@/lib/authz/organizations'
import { requireProjectAccess } from '@/lib/authz/projects'
import type { FileServer } from '@/lib/db/schema/file-servers'
import { listProjects, projectsHolding } from '@/lib/projects/service'
import { ask } from './ask'
import { openCallsOf } from './call-repository'
import { CODE_LIFETIME_MS, codeHashOf, mintCode } from './credential'
import { badQuestion, folderGone, notSharedAnyMore, onlyAdministrators } from './errors'
import { likelyProjects, type NamedProject } from './likely-project'
import { deleteLink, insertLink, linksOfOffice, linksOfProject, projectsOfServer, type OfficeLink } from './link-repository'
import { callTopic, serverTopic, tellOffice, wake } from './live'
import { folded, joined, lastNameOf, spelled, stepsOf } from './mount'
import { linkedFolderOf, mountedIn, requireFileServer, shareOf } from './reach'
import { listInstallers } from './release'
import { deleteServer, findServer, insertCode, isConnected, listServers } from './server-repository'
import { FILE_SERVER_LIMITS, type FileServerCode, type FileServersView, type FileServerView, type FoldersToLink, type FolderToLink, type LinkedFolder, type LinkRequest } from './wire'

const LISTING_MS = 40_000

function requireAdministrator(session: AuthorizedSession): void {
  requireFileServer(session)
  if (!isOrgAdmin(session)) throw onlyAdministrators()
}

const unknownServer = () => new NotFoundError('This server is not connected to the office any more.', { reason: 'unknown_server' })

async function requireServerOf({ organizationId }: AuthorizedSession, serverId: string): Promise<FileServer> {
  const server = await findServer(organizationId, serverId)
  if (!server) throw unknownServer()
  return server
}

/** Of projects this administrator may not open, not even that they are linked is told. */
async function linksInSight(session: AuthorizedSession): Promise<OfficeLink[]> {
  const links = await linksOfOffice(session.organizationId)
  const linked = [...new Map(links.map(({ project }) => [project.id, project])).values()]
  const open = new Set((await projectsHolding(session, linked)).map(({ id }) => id))
  return links.filter(({ project }) => open.has(project.id))
}

function serverView(server: FileServer, links: readonly OfficeLink[], now: Date): FileServerView {
  const { id, name, platform, version, connectedAt, lastSeenAt, folders, reading } = server
  return {
    id,
    name,
    platform,
    version,
    connected: isConnected(server, now),
    connectedAt: connectedAt.toISOString(),
    lastSeenAt: lastSeenAt.toISOString(),
    folders,
    reading,
    links: links.filter(({ serverId }) => serverId === id).map(({ folder, project }) => ({ projectId: project.id, projectName: project.name, folder })),
  }
}

export async function listFileServers(session: AuthorizedSession, now = new Date()): Promise<FileServersView> {
  requireAdministrator(session)
  const [servers, links, installers] = await Promise.all([listServers(session.organizationId), linksInSight(session), listInstallers()])
  return { servers: servers.map((server) => serverView(server, links, now)), installers }
}

export async function createConnectCode(session: AuthorizedSession, now = new Date()): Promise<FileServerCode> {
  requireAdministrator(session)
  const code = mintCode()
  const expiresAt = new Date(now.getTime() + CODE_LIFETIME_MS)
  await insertCode(session.organizationId, session.userId, codeHashOf(code)!, expiresAt)
  return { code, expiresAt: expiresAt.toISOString() }
}

/** Without the feature check: an administrator can always cut a server off. */
export async function disconnectFileServer(session: AuthorizedSession, serverId: string, request?: Request): Promise<void> {
  if (!isOrgAdmin(session)) throw onlyAdministrators()
  const { organizationId } = session
  const [waiting, linked] = await Promise.all([openCallsOf(session, serverId), projectsOfServer(organizationId, serverId)])
  const server = await deleteServer(organizationId, serverId)
  if (!server) throw unknownServer()
  await Promise.all([wake(serverTopic(serverId)), ...waiting.map((callId) => wake(callTopic(callId)))])
  await tellOffice(organizationId, { kind: 'file-server.servers' })
  for (const projectId of linked) await tellOffice(organizationId, { kind: 'file-server.links', projectId })
  await recordAuditEvent({
    organizationId,
    actor: { userId: session.userId, email: session.email },
    action: 'file_server.disconnected',
    targetType: 'file_server',
    targetId: serverId,
    metadata: { because: 'person', name: server.name, platform: server.platform },
    request,
  })
}

interface Sight {
  projects: readonly NamedProject[]
  links: readonly OfficeLink[]
}

function folderToLink(serverId: string, folder: string, facts: { files?: number; modified?: string }, { projects, links }: Sight): FolderToLink {
  return {
    folder,
    name: lastNameOf(folder),
    files: facts.files ?? null,
    modified: facts.modified ?? null,
    linkedTo: links.filter((link) => link.serverId === serverId && folded(link.folder) === folded(folder)).map(({ project }) => ({ projectId: project.id, projectName: project.name })),
    likely: likelyProjects(lastNameOf(folder), projects),
  }
}

/** The way to a folder of this server, beginning with the shared folder as the server names it. */
function placeOnServer(server: FileServer, folder: string): { folder: string } {
  const steps = stepsOf(folder)
  const share = steps && shareOf(server, folder)
  if (!steps || steps.length === 0) throw badQuestion('Name a folder as the server lists it: the shared folder, then the way below it.')
  if (!share) throw notSharedAnyMore(server.name, steps[0])
  return { folder: joined(share.name, ...steps.slice(1)) }
}

/** The folders of a server, for an administrator to link: the shared ones without a path, else what lies in it. */
export async function browseForLinking(session: AuthorizedSession, serverId: string, path = '', signal?: AbortSignal): Promise<FoldersToLink> {
  requireAdministrator(session)
  const server = await requireServerOf(session, serverId)
  const sight: Sight = { links: await linksInSight(session), projects: await listProjects(session) }
  const about = { serverId, serverName: server.name }
  if (path.trim() === '') return { ...about, path: '', folders: server.folders.map(({ name }) => folderToLink(serverId, name, {}, sight)), complete: true }
  const { folder } = placeOnServer(server, path)
  const { result } = await ask(session, server, { tool: 'list', arguments: { folder, limit: FILE_SERVER_LIMITS.rows }, timeoutMs: LISTING_MS }, signal)
  const folders = result.entries.filter(({ kind }) => kind === 'folder').map((entry) => folderToLink(serverId, joined(folder, entry.path), entry, sight))
  return { ...about, path: folder, folders, complete: result.complete }
}

async function requireLinking(session: AuthorizedSession, projectId: string): Promise<void> {
  requireAdministrator(session)
  await requireProjectAccess(session, projectId, 'project:view')
}

const foldersOf = async ({ organizationId }: AuthorizedSession, projectId: string): Promise<LinkedFolder[]> => (await mountedIn(organizationId, projectId)).map((mounted) => linkedFolderOf(mounted))

async function requireThere(session: AuthorizedSession, server: FileServer, folder: string): Promise<void> {
  try {
    await ask(session, server, { tool: 'list', arguments: { folder, limit: 1 }, timeoutMs: LISTING_MS })
  } catch (error) {
    throw error instanceof NotFoundError ? folderGone(server.name, folder) : error
  }
}

async function changedLinks(session: AuthorizedSession, projectId: string, action: 'file_server.folder_linked' | 'file_server.folder_unlinked', serverId: string, request?: Request): Promise<void> {
  const { organizationId, userId, email } = session
  await tellOffice(organizationId, { kind: 'file-server.links', projectId })
  await recordAuditEvent({ organizationId, actor: { userId, email }, action, targetType: 'project', targetId: projectId, alsoTargets: [{ type: 'file_server', id: serverId }], request })
}

/** Answers the project’s folders after the change. */
export async function linkFolder(session: AuthorizedSession, projectId: string, { serverId, folder: asked }: LinkRequest, request?: Request): Promise<LinkedFolder[]> {
  await requireLinking(session, projectId)
  const server = await requireServerOf(session, serverId)
  const { folder } = placeOnServer(server, asked)
  const linked = await linksOfProject(session.organizationId, projectId)
  if (!linked.some((link) => link.server.id === serverId && spelled(link.folder) === spelled(folder))) {
    await requireThere(session, server, folder)
    if (await insertLink(session.organizationId, projectId, { serverId, folder }, session.userId)) await changedLinks(session, projectId, 'file_server.folder_linked', serverId, request)
  }
  return foldersOf(session, projectId)
}

export async function unlinkFolder(session: AuthorizedSession, projectId: string, { serverId, folder }: LinkRequest, request?: Request): Promise<LinkedFolder[]> {
  await requireLinking(session, projectId)
  if (await deleteLink(session.organizationId, projectId, { serverId, folder })) await changedLinks(session, projectId, 'file_server.folder_unlinked', serverId, request)
  return foldersOf(session, projectId)
}
