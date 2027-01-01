'use client'

import { listFoldersToLink } from '@/adapters/api/file-server-client'
import type { FoldersToLink, FolderToLink } from '@/lib/file-server/wire'
import { holdsProjects } from '../lib/matching'
import { useLoaded, type Loaded } from './use-loaded'

export interface FolderGroup {
  /** The shared folder these lie in; `null` for the shared folders themselves, or for a folder that was opened. */
  within: FolderToLink | null
  folders: readonly FolderToLink[]
}

export interface ListedFolders {
  groups: readonly FolderGroup[]
  files: readonly string[]
  missing: readonly string[]
  complete: boolean
}

const OPENED_AT_ONCE = 6

type Ask = (path: string) => Promise<FoldersToLink>

export async function inTurns<T, R>(all: readonly T[], work: (one: T) => Promise<R>, atOnce = OPENED_AT_ONCE): Promise<R[]> {
  const done: R[] = []
  for (let at = 0; at < all.length; at += atOnce) done.push(...(await Promise.all(all.slice(at, at + atOnce).map(work))))
  return done
}

/** The start opens each shared folder that holds projects, so that the projects are there to be matched at once. */
export async function listGroups(path: string, ask: Ask): Promise<ListedFolders> {
  const here = await ask(path)
  if (path !== '') return { groups: [{ within: null, folders: here.folders }], files: here.files, missing: here.missing, complete: here.complete }
  const opened = await inTurns(here.folders.filter(holdsProjects), async (within) => {
    const inside = await ask(within.folder).catch(() => null)
    return { within, folders: inside?.folders ?? [], missing: inside?.missing ?? [], complete: inside?.complete ?? false }
  })
  const filled = opened.filter(({ folders }) => folders.length > 0)
  const asTheyAre = here.folders.filter((shared) => !filled.some(({ within }) => within === shared))
  return {
    groups: [...(asTheyAre.length > 0 ? [{ within: null, folders: asTheyAre }] : []), ...filled.map(({ within, folders }) => ({ within, folders }))],
    files: [],
    missing: [...here.missing, ...opened.flatMap(({ missing }) => missing)],
    complete: here.complete && opened.every(({ complete }) => complete),
  }
}

/** A server that is away is not asked: it would name its shared folders and nothing in them. One that comes back is asked by itself. */
export const useFoldersToLink = (serverId: string, path: string, reachable: boolean): Loaded<ListedFolders> =>
  useLoaded(JSON.stringify([serverId, path, reachable]), (signal) =>
    reachable ? listGroups(path, (at) => listFoldersToLink(serverId, at, signal)) : Promise.reject(new Error(`file server ${serverId} is away`))
  )
