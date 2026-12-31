import 'server-only'
import { ApiError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { isFileServerEnabled } from '@/lib/authz/feature-flags'
import { isOrgAdmin } from '@/lib/authz/organizations'
import { requireProjectAccess } from '@/lib/authz/projects'
import type { FileServer, FileServerKeptFile } from '@/lib/db/schema/file-servers'
import type { LoggedServerFile } from '@/lib/download-log/service'
import { notSharedAnyMore, notSwitchedOn, nothingLinked, serverAway, shareAway } from './errors'
import { linksOfProject, type ProjectLink } from './link-repository'
import { folded, joined, mountPath, spelled, stepsOf, type MountPlace } from './mount'
import { pathKeyOf } from './kept-repository'
import { isConnected } from './server-repository'
import { serversMissed } from './standing-notices'
import type { FolderProblem, LinkedFolder, SharedFolder } from './wire'

export interface Mounted extends ProjectLink {
  share: SharedFolder | null
}

export function requireFileServer(session: AuthorizedSession): void {
  if (!isFileServerEnabled(session)) throw notSwitchedOn()
}

export function shareOf(server: Pick<FileServer, 'folders' | 'platform'>, folder: string): SharedFolder | null {
  const [first] = stepsOf(folder, server.platform) ?? []
  return (first !== undefined && server.folders.find(({ name }) => folded(name) === folded(first))) || null
}

export async function mountedIn(organizationId: string, projectId: string): Promise<Mounted[]> {
  const links = await linksOfProject(organizationId, projectId)
  return links.map((link) => ({ ...link, share: shareOf(link.server, link.folder) }))
}

/** What of the office’s server this person sees through this project. A closed project opens its files to the whole office, not the server behind it. */
export async function mountedFor(session: AuthorizedSession, projectId: string): Promise<Mounted[]> {
  requireFileServer(session)
  const { readsBecauseClosed } = await requireProjectAccess(session, projectId, 'project:view')
  if (readsBecauseClosed) return []
  const mounted = await mountedIn(session.organizationId, projectId)
  serversMissed(mounted.map(({ server }) => server))
  return mounted
}

/** The linked folders this person sees, none where they may not or the office has no server. */
export async function foldersFor(session: AuthorizedSession, projectId: string | null): Promise<Mounted[]> {
  if (projectId === null || !isFileServerEnabled(session)) return []
  return mountedFor(session, projectId).catch((error: unknown) => {
    if (error instanceof ApiError) return []
    throw error
  })
}

export function placeIn(mounted: readonly Mounted[], { path, pathKey }: FileServerKeptFile): MountPlace<Mounted> | null {
  const within = mounted.find(({ server, folder }) => pathKeyOf(server, path) === pathKey && folded(path).startsWith(`${folded(folder)}/`))
  return within ? { mounted: within, below: spelled(path).slice(spelled(within.folder).length + 1) } : null
}

export async function requireMounted(session: AuthorizedSession, projectId: string): Promise<Mounted[]> {
  const mounted = await mountedFor(session, projectId)
  if (mounted.length === 0) throw nothingLinked(isOrgAdmin(session))
  return mounted
}

function problemOf({ share, missingSince }: Mounted): FolderProblem | null {
  if (share === null) return 'not_shared'
  if (share.problem !== null) return 'unreachable'
  return missingSince ? 'missing' : null
}

export function linkedFolderOf(mounted: Mounted, now = new Date()): LinkedFolder {
  const { name, folder, linkedAt, server, share } = mounted
  const connected = isConnected(server, now)
  return {
    path: mountPath(name),
    name,
    folder,
    serverId: server.id,
    serverName: server.name,
    connected,
    awaySince: connected ? null : server.lastSeenAt.toISOString(),
    signedOff: server.credentialSelector === null,
    problem: connected ? problemOf(mounted) : null,
    saves: share?.saves ?? false,
    linkedAt: linkedAt.toISOString(),
  }
}

export function requireReachable(mounted: Mounted): void {
  const { connected, problem, awaySince, serverName, folder } = linkedFolderOf(mounted)
  if (!connected) throw serverAway(serverName, awaySince)
  if (problem === 'not_shared') throw notSharedAnyMore(serverName, folder)
  if (problem === 'unreachable') throw shareAway(serverName, folder)
}

/** The file as the access log names it: by server and disk, not by the name its folder has in this project. */
export const asLogged = ({ mounted, below }: MountPlace<Mounted>): LoggedServerFile => ({ projectId: mounted.projectId, serverName: mounted.server.name, path: joined(mounted.folder, below) })
