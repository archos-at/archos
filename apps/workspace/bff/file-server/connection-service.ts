import 'server-only'
import { ApiError, NotFoundError } from '@/lib/api/errors'
import { recordAuditEvent } from '@/lib/audit/service'
import type { AuthorizedSession } from '@/lib/auth/types'
import { isOrgAdmin } from '@/lib/authz/organizations'
import { requireProjectAccess } from '@/lib/authz/projects'
import { PRODUCT_NAME } from '@/lib/brand'
import type { FileServer } from '@/lib/db/schema/file-servers'
import { contentDisposition } from '@/lib/documents/content-disposition'
import { listProjects, projectsHolding } from '@/lib/projects/service'
import { ask } from './ask'
import { openCallsOf } from './call-repository'
import { CODE_LIFETIME_MS, codeHashOf, mintCode } from './credential'
import { badQuestion, folderGone, notSharedAnyMore, onlyAdministrators, reasonOf } from './errors'
import type { FolderLink, LinkedAtOnce } from './folder-links'
import { likelyProjects, type NamedProject } from './likely-project'
import { deleteLink, insertLinks, linksOfOffice, linksOfProject, type OfficeLink } from './link-repository'
import { callTopic, serverTopic, tellOffice, wake } from './live'
import { folded, joined, lastNameOf, parentOf, spelled, stepsOf } from './mount'
import { linkedFolderOf, mountedIn, requireFileServer, shareOf } from './reach'
import { currentOffer, openInstaller } from './release'
import { deleteServer, findServer, insertCode, isConnected, listServers } from './server-repository'
import { FILE_SERVER_LIMITS, fileServerParams, type FileServerCode, type FileServersView, type FileServerView, type FoldersToLink, type FolderToLink, type LinkedFolder, type LinkRequest } from './wire'

const LISTING_MS = 40_000

function requireAdministrator(session: AuthorizedSession): void {
  requireFileServer(session)
  if (!isOrgAdmin(session)) throw onlyAdministrators()
}

const unknownServer = () => new NotFoundError('This server is not connected to the office any more.', { reason: 'unknown_server' })

const isServerId = (serverId: string): boolean => fileServerParams.safeParse({ serverId }).success

async function requireServerOf({ organizationId }: AuthorizedSession, serverId: string): Promise<FileServer> {
  const server = isServerId(serverId) && (await findServer(organizationId, serverId))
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
  const [servers, links, offer] = await Promise.all([listServers(session.organizationId), linksInSight(session), currentOffer()])
  return { servers: servers.map((server) => serverView(server, links, now)), ...offer }
}

export async function createConnectCode(session: AuthorizedSession, now = new Date()): Promise<FileServerCode> {
  requireAdministrator(session)
  const code = mintCode()
  const expiresAt = new Date(now.getTime() + CODE_LIFETIME_MS)
  await insertCode(session.organizationId, session.userId, codeHashOf(code)!, expiresAt)
  return { code, expiresAt: expiresAt.toISOString() }
}

export async function downloadInstaller(session: AuthorizedSession, system: string, signal: AbortSignal): Promise<Response> {
  requireAdministrator(session)
  const { body, bytes, extension } = await openInstaller(system, signal)
  const { code } = await createConnectCode(session)
  return new Response(body, {
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Length': String(bytes),
      'Content-Disposition': contentDisposition('attachment', `${PRODUCT_NAME}-Server-${code}${extension}`),
      'Cache-Control': 'private, no-store',
    },
  })
}

/** Without the feature check: an administrator can always cut a server off. */
export async function disconnectFileServer(session: AuthorizedSession, serverId: string, request?: Request): Promise<void> {
  if (!isOrgAdmin(session)) throw onlyAdministrators()
  if (!isServerId(serverId)) throw unknownServer()
  const { organizationId } = session
  const waiting = await openCallsOf(session, serverId)
  const server = await deleteServer(organizationId, serverId)
  if (!server) throw unknownServer()
  await Promise.all([serverTopic(serverId), ...waiting.map(callTopic)].map(wake))
  await tellOffice(organizationId)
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
  const steps = stepsOf(folder, server.platform)
  const share = steps && shareOf(server, folder)
  if (!steps || steps.length === 0) throw badQuestion('Name a folder as the server lists it: the shared folder, then the way below it.')
  if (!share) throw notSharedAnyMore(server.name, steps[0])
  return { folder: joined(share.name, ...steps.slice(1)) }
}

export async function browseForLinking(session: AuthorizedSession, serverId: string, path = '', signal?: AbortSignal): Promise<FoldersToLink> {
  requireAdministrator(session)
  const server = await requireServerOf(session, serverId)
  const sight: Sight = { links: await linksInSight(session), projects: await listProjects(session) }
  const about = { serverId, serverName: server.name }
  if (path === '') return { ...about, path: '', folders: server.folders.map(({ name }) => folderToLink(serverId, name, {}, sight)), complete: true }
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

async function requireThere(session: AuthorizedSession, server: FileServer, folder: string, signal?: AbortSignal): Promise<void> {
  try {
    await ask(session, server, { tool: 'list', arguments: { folder, limit: 1 }, timeoutMs: LISTING_MS }, signal)
  } catch (error) {
    throw error instanceof NotFoundError ? folderGone(server.name, folder) : error
  }
}

async function changedLinks(session: AuthorizedSession, action: 'file_server.folder_linked' | 'file_server.folder_unlinked', serverId: string, changed: readonly FolderLink[], request?: Request): Promise<void> {
  if (changed.length === 0) return
  const { organizationId, userId, email } = session
  await tellOffice(organizationId)
  for (const { projectId, folder } of changed) {
    await recordAuditEvent({
      organizationId,
      actor: { userId, email },
      action,
      targetType: 'project',
      targetId: projectId,
      alsoTargets: [{ type: 'file_server', id: serverId }],
      metadata: { folder },
      request,
    })
  }
}

export async function linkFolder(session: AuthorizedSession, projectId: string, { serverId, folder: asked }: LinkRequest, request?: Request): Promise<LinkedFolder[]> {
  await requireLinking(session, projectId)
  const server = await requireServerOf(session, serverId)
  const { folder } = placeOnServer(server, asked)
  const linked = await linksOfProject(session.organizationId, projectId)
  if (!linked.some((link) => link.server.id === serverId && spelled(link.folder) === spelled(folder))) {
    await requireThere(session, server, folder, request?.signal)
    const made = await insertLinks(session.organizationId, serverId, [{ projectId, folder }], session.userId)
    await changedLinks(session, 'file_server.folder_linked', serverId, made, request)
  }
  return foldersOf(session, projectId)
}

async function foldersListedIn(parent: string, folders: readonly string[], session: AuthorizedSession, server: FileServer, signal: AbortSignal): Promise<ReadonlySet<string>> {
  if (parent === '') return new Set(folders.map(spelled))
  const { result } = await ask(session, server, { tool: 'list', arguments: { folder: parent, limit: FILE_SERVER_LIMITS.rows }, timeoutMs: LISTING_MS }, signal)
  const listed = new Set(result.entries.filter(({ kind }) => kind === 'folder').map(({ path }) => spelled(joined(parent, path))))
  if (result.complete) return listed
  const isThere = async (folder: string): Promise<string[]> => {
    try {
      await requireThere(session, server, folder, signal)
      return [spelled(folder)]
    } catch (error) {
      if (error instanceof NotFoundError) return []
      throw error
    }
  }
  const beyond = await Promise.all(folders.filter((folder) => !listed.has(spelled(folder))).map(isThere))
  return new Set([...listed, ...beyond.flat()])
}

export async function linkFolders(session: AuthorizedSession, serverId: string, asked: readonly FolderLink[], request: Request): Promise<LinkedAtOnce> {
  requireAdministrator(session)
  const server = await requireServerOf(session, serverId)
  const open = new Set((await listProjects(session)).map(({ id }) => id))
  const failed: LinkedAtOnce['failed'] = []
  const placed: { link: FolderLink; folder: string }[] = []
  for (const link of asked) {
    try {
      if (!open.has(link.projectId)) throw new NotFoundError('Project not found', { reason: 'unknown_project' })
      placed.push({ link, folder: placeOnServer(server, link.folder).folder })
    } catch (error) {
      if (!(error instanceof ApiError)) throw error
      failed.push({ ...link, reason: reasonOf(error) })
    }
  }
  const there: typeof placed = []
  await Promise.all(
    [...Map.groupBy(placed, ({ folder }) => parentOf(folder))].map(async ([parent, inside]) => {
      try {
        const found = await foldersListedIn(parent, inside.map(({ folder }) => folder), session, server, request.signal)
        for (const one of inside) {
          if (found.has(spelled(one.folder))) there.push(one)
          else failed.push({ ...one.link, reason: 'folder_gone' })
        }
      } catch (error) {
        if (!(error instanceof ApiError)) throw error
        failed.push(...inside.map(({ link }) => ({ ...link, reason: reasonOf(error) })))
      }
    })
  )
  const placeKey = (projectId: string, folder: string): string => JSON.stringify([projectId, spelled(folder)])
  const already = new Set((await linksOfOffice(session.organizationId)).filter((link) => link.serverId === serverId).map(({ project, folder }) => placeKey(project.id, folder)))
  const fresh = there.map(({ link, folder }) => ({ projectId: link.projectId, folder })).filter(({ projectId, folder }) => !already.has(placeKey(projectId, folder)))
  const made = await insertLinks(session.organizationId, serverId, fresh, session.userId)
  await changedLinks(session, 'file_server.folder_linked', serverId, made, request)
  return { linked: there.map(({ link }) => link), failed }
}

export async function unlinkFolder(session: AuthorizedSession, projectId: string, { serverId, folder }: LinkRequest, request?: Request): Promise<LinkedFolder[]> {
  await requireLinking(session, projectId)
  if (await deleteLink(session.organizationId, projectId, { serverId, folder })) await changedLinks(session, 'file_server.folder_unlinked', serverId, [{ projectId, folder }], request)
  return foldersOf(session, projectId)
}
