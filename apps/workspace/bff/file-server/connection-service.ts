import 'server-only'
import { ApiError, NotFoundError } from '@/lib/api/errors'
import { recordAuditEvent } from '@/lib/audit/service'
import { resolvePinnedRequesterSessionStrict } from '@/lib/auth/pinned-session'
import type { AuthorizedSession } from '@/lib/auth/types'
import { isFileServerEnabled } from '@/lib/authz/feature-flags'
import { isOrgAdmin } from '@/lib/authz/organizations'
import { requireProjectAccess } from '@/lib/authz/projects'
import type { FileServer } from '@/lib/db/schema/file-servers'
import { listProjects, projectsHolding } from '@/lib/projects/service'
import { resolvePeople } from '@/lib/sharing/directory'
import { inPool } from '@/lib/utils/in-pool'
import { ask } from './ask'
import { openCallsOf } from './call-repository'
import { CODE_LIFETIME_MS, codeHashOf, LINK_LIFETIME_MS, mintCode } from './credential'
import { badQuestion, folderGone, notSharedAnyMore, onlyAdministrators, reasonOf } from './errors'
import type { FolderLink, LinkedAtOnce } from './folder-links'
import { likelyProjects, type NamedProject } from './likely-project'
import { deleteLink, insertLinks, linksOfOffice, linksOfProject, type OfficeLink } from './link-repository'
import { callTopic, serverTopic, tellOffice, wake } from './live'
import { folded, joined, lastNameOf, parentOf, spelled, stepsOf } from './mount'
import { moveLinks } from './moved-folder-repository'
import { requestAnswered } from './folder-request'
import { linkedFolderOf, mountedIn, requireFileServer, shareOf } from './reach'
import { lookSoon } from './recognise'
import { carriesProjectNumber, isYear, sortsProjects } from './project-folders'
import { currentOffer, latestVersion, openInstaller, withCodeInName } from './release'
import { deleteLinkToConnect, deleteServer, findServer, insertCode, isConnected, listServers, openLinks, signOff } from './server-repository'
import { serverUpdate } from './server-update'
import { outageOver } from './standing-notices'
import { FILE_SERVER_LIMITS, fileServerParams, invitationParams, type CodeRequest, type FileServerCode, type FileServersView, type FileServerView, type FoldersToLink, type FolderToLink, type LinkedFolder, type LinkFolderRequest, type LinkRequest, type OpenInvitation } from './wire'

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

function serverView(server: FileServer, links: readonly OfficeLink[], latest: string | null, now: Date): FileServerView {
  const { id, name, platform, version, connectedAt, lastSeenAt, folders, reading, reportedUpdate } = server
  const connected = isConnected(server, now)
  return {
    id,
    name,
    platform,
    version,
    connected,
    signedOff: server.credentialSelector === null,
    connectedAt: connectedAt.toISOString(),
    lastSeenAt: lastSeenAt.toISOString(),
    folders,
    reading,
    update: connected ? serverUpdate(version, reportedUpdate, latest) : null,
    links: links.filter(({ serverId }) => serverId === id).map(({ folder, project, missing }) => ({ projectId: project.id, projectName: project.name, folder, missing })),
  }
}

/** A link dies with its maker's right to make one. Where nobody can say, it is shown. */
async function mayStillConnect(organizationId: string, userId: string): Promise<boolean> {
  try {
    const maker = await resolvePinnedRequesterSessionStrict({ organizationId, userId, email: null })
    return maker !== null && isOrgAdmin(maker) && isFileServerEnabled(maker)
  } catch {
    return true
  }
}

async function openInvitations({ organizationId }: AuthorizedSession, now: Date): Promise<OpenInvitation[]> {
  const made = await openLinks(organizationId, now)
  const makers = new Map(await Promise.all([...new Set(made.map(({ createdBy }) => createdBy))].map(async (userId) => [userId, await mayStillConnect(organizationId, userId)] as const)))
  const links = made.filter(({ createdBy }) => makers.get(createdBy))
  const people = await resolvePeople(organizationId, links.map(({ createdBy }) => createdBy))
  return links.map(({ id, createdBy, expiresAt }) => ({ id, madeBy: people.get(createdBy)?.name ?? null, expiresAt: expiresAt.toISOString() }))
}

export async function listFileServers(session: AuthorizedSession, now = new Date()): Promise<FileServersView> {
  requireAdministrator(session)
  const [servers, links, offer, latest, invitations] = await Promise.all([listServers(session.organizationId), linksInSight(session), currentOffer(), latestVersion(), openInvitations(session, now)])
  return { servers: servers.map((server) => serverView(server, links, latest, now)), ...offer, invitations }
}

async function invitationChanged({ organizationId, userId, email }: AuthorizedSession, action: 'file_server.invitation_made' | 'file_server.invitation_withdrawn', targetId: string, request?: Request): Promise<void> {
  await tellOffice(organizationId)
  await recordAuditEvent({ organizationId, actor: { userId, email }, action, targetType: 'file_server_invitation', targetId, request })
}

export async function createConnectCode(session: AuthorizedSession, { asLink = false }: Partial<CodeRequest> = {}, request?: Request, now = new Date()): Promise<FileServerCode> {
  requireAdministrator(session)
  const code = mintCode()
  const codeHash = codeHashOf(code)!
  const expiresAt = new Date(now.getTime() + (asLink ? LINK_LIFETIME_MS : CODE_LIFETIME_MS))
  await insertCode(session.organizationId, session.userId, codeHash, now, expiresAt)
  if (asLink) await invitationChanged(session, 'file_server.invitation_made', codeHash, request)
  return { code, expiresAt: expiresAt.toISOString() }
}

export async function withdrawInvitation(session: AuthorizedSession, invitationId: string, request?: Request): Promise<void> {
  if (!isOrgAdmin(session)) throw onlyAdministrators()
  const known = invitationParams.safeParse({ invitationId }).success && (await deleteLinkToConnect(session.organizationId, invitationId, new Date()))
  if (!known) throw new NotFoundError('This link is not open any more: it was used, withdrawn or ran out.', { reason: 'unknown_invitation' })
  await invitationChanged(session, 'file_server.invitation_withdrawn', invitationId, request)
}

export async function downloadInstaller(session: AuthorizedSession, system: string, signal: AbortSignal): Promise<Response> {
  requireAdministrator(session)
  const installer = await openInstaller(system, signal)
  return withCodeInName(installer, (await createConnectCode(session)).code)
}

async function cutOff({ organizationId, userId, email }: AuthorizedSession, server: FileServer, waiting: readonly string[], action: 'file_server.disconnected' | 'file_server.removed', request?: Request): Promise<void> {
  await Promise.all([serverTopic(server.id), ...waiting.map(callTopic)].map(wake))
  await tellOffice(organizationId)
  await outageOver(server)
  await recordAuditEvent({
    organizationId,
    actor: { userId, email },
    action,
    targetType: 'file_server',
    targetId: server.id,
    metadata: { ...(action === 'file_server.disconnected' ? { because: 'person' } : {}), name: server.name, platform: server.platform },
    request,
  })
}

/** Without the feature check, like removing it: an administrator can always cut a server off. */
export async function disconnectFileServer(session: AuthorizedSession, serverId: string, request?: Request): Promise<void> {
  if (!isOrgAdmin(session)) throw onlyAdministrators()
  const server = await requireServerOf(session, serverId)
  if (await signOff(server)) await cutOff(session, server, await openCallsOf(session, serverId), 'file_server.disconnected', request)
}

export async function removeFileServer(session: AuthorizedSession, serverId: string, request?: Request): Promise<void> {
  if (!isOrgAdmin(session)) throw onlyAdministrators()
  await requireServerOf(session, serverId)
  const waiting = await openCallsOf(session, serverId)
  const server = await deleteServer(session.organizationId, serverId)
  if (!server) throw unknownServer()
  await cutOff(session, server, waiting, 'file_server.removed', request)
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
    likely: likelyProjects(lastNameOf(folder), projects, stepsOf(parentOf(folder)) ?? []),
    holds: null,
  }
}

function placeOnServer(server: FileServer, folder: string): { folder: string } {
  const steps = stepsOf(folder, server.platform)
  const share = steps && shareOf(server, folder)
  if (!steps || steps.length === 0) throw badQuestion('Name a folder as the server lists it: the shared folder, then the way below it.')
  if (!share) throw notSharedAnyMore(server.name, steps[0])
  return { folder: joined(share.name, ...steps.slice(1)) }
}

interface Listing {
  session: AuthorizedSession
  server: FileServer
  sight: Sight
  signal?: AbortSignal
  left: number
}

const LOOKED_INTO_AT_MOST = 24
const LOOKED_INTO_AT_ONCE = 6
const LEVELS_OF_SORTING = 3
const LIKELY_ENOUGH = 0.5

async function foldersIn({ session, server, sight, signal }: Listing, folder: string): Promise<{ folders: FolderToLink[]; unopened: string[]; complete: boolean }> {
  const { result } = await ask(session, server, { tool: 'list', arguments: { folder, limit: FILE_SERVER_LIMITS.rows }, timeoutMs: LISTING_MS }, signal)
  const folders = result.entries.filter(({ kind }) => kind === 'folder').map((entry) => folderToLink(server.id, joined(folder, entry.path), entry, sight))
  return { folders, unopened: result.unopened ?? [], complete: result.next_offset == null }
}

const mayHoldProjects = ({ name, linkedTo, likely, files }: FolderToLink): boolean =>
  files !== 0 && linkedTo.length === 0 && !carriesProjectNumber(name) && !likely.some(({ score }) => score >= LIKELY_ENOUGH)

async function withSortedOut(listing: Listing, folders: readonly FolderToLink[], level = 1): Promise<FolderToLink[]> {
  const candidates = level > LEVELS_OF_SORTING ? [] : folders.filter(mayHoldProjects).toSorted((one, other) => Number(isYear(other.name)) - Number(isYear(one.name)))
  const chosen = candidates.slice(0, listing.left)
  listing.left -= chosen.length
  const opened = await inPool(chosen, LOOKED_INTO_AT_ONCE, async (sorting) => {
    const inside = await foldersIn(listing, sorting.folder).catch((error: unknown) => {
      if (error instanceof ApiError) return null
      throw error
    })
    return inside && sortsProjects(sorting.name, inside.folders.map(({ name }) => name)) ? { sorting, inside: inside.folders } : null
  })
  const held = new Map<FolderToLink, FolderToLink[]>()
  for (const one of opened) if (one) held.set(one.sorting, await withSortedOut(listing, one.inside, level + 1))
  return folders.flatMap((folder) => {
    const inside = held.get(folder)
    return inside ? [{ ...folder, likely: [], holds: inside.filter(({ holds }) => holds === null).length }, ...inside] : [folder]
  })
}

export async function browseForLinking(session: AuthorizedSession, serverId: string, path = '', signal?: AbortSignal): Promise<FoldersToLink> {
  requireAdministrator(session)
  const server = await requireServerOf(session, serverId)
  const sight: Sight = { links: await linksInSight(session), projects: await listProjects(session) }
  const about = { serverId, serverName: server.name }
  if (path === '') return { ...about, path: '', folders: server.folders.map(({ name }) => folderToLink(serverId, name, {}, sight)), missing: [], complete: true }
  const { folder } = placeOnServer(server, path)
  const listing: Listing = { session, server, sight, signal, left: LOOKED_INTO_AT_MOST }
  const { folders, unopened, complete } = await foldersIn(listing, folder)
  const listed = new Set(folders.map(({ name }) => name))
  const missing = unopened.filter((path) => stepsOf(path, server.platform)?.length === 1 && !listed.has(path))
  return { ...about, path: folder, folders: carriesProjectNumber(lastNameOf(folder)) ? folders : await withSortedOut(listing, folders), missing, complete }
}

async function requireLinking(session: AuthorizedSession, projectId: string): Promise<void> {
  requireAdministrator(session)
  await requireProjectAccess(session, projectId, 'project:view')
}

const foldersOf = async ({ organizationId }: AuthorizedSession, projectId: string): Promise<LinkedFolder[]> => (await mountedIn(organizationId, projectId)).map((mounted) => linkedFolderOf(mounted))

async function requireThere(session: AuthorizedSession, server: FileServer, folder: string, signal?: AbortSignal): Promise<string | null> {
  try {
    const { result } = await ask(session, server, { tool: 'list', arguments: { folder, limit: 1, with_ids: true }, timeoutMs: LISTING_MS }, signal)
    return result.id ?? null
  } catch (error) {
    throw error instanceof NotFoundError ? folderGone(server.name, folder) : error
  }
}

async function changedLinks(session: AuthorizedSession, action: 'file_server.folder_linked' | 'file_server.folder_unlinked', serverId: string, changed: readonly FolderLink[], request?: Request): Promise<void> {
  if (changed.length === 0) return
  const { organizationId, userId, email } = session
  await tellOffice(organizationId)
  for (const { projectId, folder } of changed) {
    if (action === 'file_server.folder_linked') {
      lookSoon(session, projectId, 'all')
      await requestAnswered(session, projectId)
    }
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

export async function linkFolder(session: AuthorizedSession, projectId: string, { serverId, folder: asked, replaces }: LinkFolderRequest, request?: Request): Promise<LinkedFolder[]> {
  await requireLinking(session, projectId)
  const server = await requireServerOf(session, serverId)
  const { folder } = placeOnServer(server, asked)
  const linked = await linksOfProject(session.organizationId, projectId)
  if (!linked.some((link) => link.server.id === serverId && spelled(link.folder) === spelled(folder))) {
    const folderId = await requireThere(session, server, folder, request?.signal)
    const lost = linked.find((link) => link.server.id === serverId && link.folder === replaces && link.missingSince !== null)
    if (lost) await moveLinks(server, { from: lost.folder, to: folder, folderId, projectId })
    const made = lost ? [{ projectId, folder }] : await insertLinks(session.organizationId, serverId, [{ projectId, folder, folderId }], session.userId)
    await changedLinks(session, 'file_server.folder_linked', serverId, made, request)
  }
  return foldersOf(session, projectId)
}

async function foldersListedIn(parent: string, folders: readonly string[], session: AuthorizedSession, server: FileServer, signal: AbortSignal): Promise<ReadonlyMap<string, string | null>> {
  if (parent === '') return new Map(folders.map((folder) => [spelled(folder), null]))
  const { result } = await ask(session, server, { tool: 'list', arguments: { folder: parent, limit: FILE_SERVER_LIMITS.rows, with_ids: true }, timeoutMs: LISTING_MS }, signal)
  const listed = new Map(result.entries.filter(({ kind }) => kind === 'folder').map(({ path, id }) => [spelled(joined(parent, path)), id ?? null]))
  if (result.complete) return listed
  const isThere = async (folder: string): Promise<[string, string | null][]> => {
    try {
      return [[spelled(folder), await requireThere(session, server, folder, signal)]]
    } catch (error) {
      if (error instanceof NotFoundError) return []
      throw error
    }
  }
  const beyond = await Promise.all(folders.filter((folder) => !listed.has(spelled(folder))).map(isThere))
  return new Map([...listed, ...beyond.flat()])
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
  const there: ((typeof placed)[number] & { folderId: string | null })[] = []
  await Promise.all(
    [...Map.groupBy(placed, ({ folder }) => parentOf(folder))].map(async ([parent, inside]) => {
      try {
        const found = await foldersListedIn(parent, inside.map(({ folder }) => folder), session, server, request.signal)
        for (const one of inside) {
          const folderId = found.get(spelled(one.folder))
          if (folderId !== undefined) there.push({ ...one, folderId })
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
  const fresh = there.map(({ link, folder, folderId }) => ({ projectId: link.projectId, folder, folderId })).filter(({ projectId, folder }) => !already.has(placeKey(projectId, folder)))
  const made = await insertLinks(session.organizationId, serverId, fresh, session.userId)
  await changedLinks(session, 'file_server.folder_linked', serverId, made, request)
  return { linked: there.map(({ link }) => link), failed }
}

export async function unlinkFolder(session: AuthorizedSession, projectId: string, { serverId, folder }: LinkRequest, request?: Request): Promise<LinkedFolder[]> {
  await requireLinking(session, projectId)
  if (await deleteLink(session.organizationId, projectId, { serverId, folder })) await changedLinks(session, 'file_server.folder_unlinked', serverId, [{ projectId, folder }], request)
  return foldersOf(session, projectId)
}
