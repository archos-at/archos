import 'server-only'
import { ApiError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { FileServer } from '@/lib/db/schema/file-servers'
import { inPool } from '@/lib/utils/in-pool'
import { ask } from './ask'
import { badQuestion, notSharedAnyMore } from './errors'
import { likelyProjects, type NamedProject } from './likely-project'
import type { OfficeLink } from './link-repository'
import { folded, joined, lastNameOf, parentOf, stepsOf } from './mount'
import { isNumbered, isOfOneProject, isYear, namesProjects, sortsProjects } from './project-folders'
import { shareOf } from './reach'
import { FILE_SERVER_LIMITS, type FolderToLink, type HeldProjects } from './wire'

export const LISTING_MS = 40_000

export interface Sight {
  projects: readonly NamedProject[]
  links: readonly OfficeLink[]
}

export function folderToLink(serverId: string, folder: string, facts: { files?: number; modified?: string }, { projects, links }: Sight): FolderToLink {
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

export function placeOnServer(server: FileServer, folder: string): { folder: string } {
  const steps = stepsOf(folder, server.platform)
  const share = steps && shareOf(server, folder)
  if (!steps || steps.length === 0) throw badQuestion('Name a folder as the server lists it: the shared folder, then the way below it.')
  if (!share) throw notSharedAnyMore(server.name, steps[0])
  return { folder: joined(share.name, ...steps.slice(1)) }
}

const LOOKED_INTO_AT_MOST = 24
const LOOKED_INTO_AT_ONCE = 6
const LEVELS_OF_SORTING = 3
const FILES_NAMED = 200

export interface Listing {
  session: AuthorizedSession
  server: FileServer
  sight: Sight
  signal?: AbortSignal
  left: number
}

export const listingOf = (session: AuthorizedSession, server: FileServer, sight: Sight, signal?: AbortSignal): Listing => ({ session, server, sight, signal, left: LOOKED_INTO_AT_MOST })

export async function foldersIn({ session, server, sight, signal }: Listing, folder: string): Promise<{ folders: FolderToLink[]; files: string[]; unopened: string[]; complete: boolean }> {
  const { result } = await ask(session, server, { tool: 'list', arguments: { folder, limit: FILE_SERVER_LIMITS.rows }, timeoutMs: LISTING_MS }, signal)
  const folders = result.entries.filter(({ kind }) => kind === 'folder').map((entry) => folderToLink(server.id, joined(folder, entry.path), entry, sight))
  const files = result.entries.filter(({ kind }) => kind === 'file').map(({ path }) => lastNameOf(path)).slice(0, FILES_NAMED)
  return { folders, files, unopened: result.unopened ?? [], complete: result.next_offset == null }
}

const isSure = ({ likely }: FolderToLink): boolean => likely.some(({ sure }) => sure)
const mayHoldProjects = (folder: FolderToLink): boolean => folder.files !== 0 && folder.linkedTo.length === 0 && !isOfOneProject(folder.name) && !isSure(folder)

/** The number of folders that can be looked into is limited, so those that most probably sort come first. */
const promise = ({ name, likely }: FolderToLink): number => (isYear(name) ? 3 : namesProjects(name) ? 2 : likely.length === 0 ? 1 : 0)

export async function withSortedOut(listing: Listing, folders: readonly FolderToLink[], level = 1): Promise<FolderToLink[]> {
  const candidates = level > LEVELS_OF_SORTING ? [] : folders.filter(mayHoldProjects).toSorted((one, other) => promise(other) - promise(one))
  const chosen = candidates.slice(0, listing.left)
  listing.left -= chosen.length
  const opened = await inPool(chosen, LOOKED_INTO_AT_ONCE, async (sorting) => {
    const inside = await foldersIn(listing, sorting.folder).catch((error: unknown) => {
      if (error instanceof ApiError) return null
      throw error
    })
    return inside && sortsProjects(sorting, inside.folders) ? { sorting, inside: inside.folders } : null
  })
  const held = new Map<FolderToLink, FolderToLink[]>()
  for (const one of opened) if (one) held.set(one.sorting, await withSortedOut(listing, one.inside, level + 1))
  return folders.flatMap((folder) => {
    const inside = held.get(folder)
    return inside ? [{ ...folder, likely: [], holds: inside.filter(({ holds }) => holds === null).length }, ...inside] : [folder]
  })
}

export const liesInOneProject = (folder: string): boolean => (stepsOf(folder) ?? []).some(isOfOneProject)

/** Told by names alone, before anything is asked. */
export function mayHoldMany(serverId: string, folder: string, inside: readonly string[], sight: Sight): boolean {
  const seen = (at: string): FolderToLink => folderToLink(serverId, at, {}, sight)
  return sortsProjects(seen(folder), inside.map(seen))
}

const NAMED_AT_MOST = 5
const changed = ({ modified }: FolderToLink): number => (modified === null ? 0 : Date.parse(modified))

/** What linking this folder would open, where it holds more than one project; `null` where it does not. */
export async function projectsHeldIn(listing: Listing, folder: string): Promise<HeldProjects | null> {
  const { folders } = await foldersIn(listing, folder)
  const sorts = sortsProjects(folderToLink(listing.server.id, folder, {}, listing.sight), folders)
  const isShared = parentOf(folder) === ''
  if (!sorts && !isShared) return null
  const all = await withSortedOut(listing, folders)
  if (!sorts && !all.some(({ holds }) => holds !== null)) return null
  const single = all.filter(({ holds }) => holds === null)
  const files = folders.reduce<number | null>((sum, one) => (sum === null || one.files === null ? null : sum + one.files), 0)
  const tells = (one: FolderToLink): number => (one.linkedTo.length > 0 || one.likely.length > 0 ? 2 : isNumbered(one.name) ? 1 : 0)
  const named = single.toSorted((one, other) => tells(other) - tells(one) || changed(other) - changed(one)).slice(0, NAMED_AT_MOST)
  return { folders: single.length, files, names: named.map(({ name }) => name) }
}
