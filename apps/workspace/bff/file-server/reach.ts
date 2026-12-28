import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { isFileServerEnabled } from '@/lib/authz/feature-flags'
import { requireProjectAccess } from '@/lib/authz/projects'
import type { FileServer } from '@/lib/db/schema/file-servers'
import type { LoggedServerFile } from '@/lib/download-log/service'
import { notSharedAnyMore, notSwitchedOn, nothingLinked, serverAway, shareAway } from './errors'
import { linksOfProject, type ProjectLink } from './link-repository'
import { folded, joined, mountPath, stepsOf, type MountPlace } from './mount'
import { isConnected } from './server-repository'
import type { FolderProblem, LinkedFolder, SharedFolder } from './wire'

/** A linked folder under the name it has in `/server/`. */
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
  return readsBecauseClosed ? [] : mountedIn(session.organizationId, projectId)
}

export async function requireMounted(session: AuthorizedSession, projectId: string): Promise<Mounted[]> {
  const mounted = await mountedFor(session, projectId)
  if (mounted.length === 0) throw nothingLinked()
  return mounted
}

function problemOf({ share }: Mounted): FolderProblem | null {
  if (share === null) return 'not_shared'
  return share.problem === null ? null : 'unreachable'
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
