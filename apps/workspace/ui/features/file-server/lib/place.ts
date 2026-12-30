import { ApiRequestError } from '@/adapters/api/api-error'
import type { FolderRequest, LinkedFolder } from '@/lib/file-server/wire'

/** What a project's files page knows about the office's servers when it opens. */
export interface ServerPlace {
  folders: readonly LinkedFolder[]
  mayLink: boolean
  /** Whether the person may file something into the project. */
  mayKeep: boolean
  /** A server of the office somebody could link a folder of, for who may. */
  serverName: string | null
  mayConnect: boolean
  request: FolderRequest | null
  askedBy: readonly string[]
}

const AWAY: ReadonlySet<string | null> = new Set(['server_away', 'folder_unreachable', 'unreachable', 'timeout', 'busy'])
const GONE: ReadonlySet<string | null> = new Set(['folder_gone', 'folder_not_shared', 'unknown_path', 'no_linked_folder', 'not_found'])

export type PlaceTrouble = 'away' | 'gone' | 'other'

export function troubleOf(problem: unknown): PlaceTrouble | null {
  if (problem === null || problem === undefined) return null
  if (!(problem instanceof ApiRequestError)) return 'other'
  if (AWAY.has(problem.reason)) return 'away'
  return GONE.has(problem.reason) || problem.status === 404 ? 'gone' : 'other'
}

export const isMissing = ({ connected, problem }: LinkedFolder): boolean => connected && problem === 'missing'
export const isAway = (folder: LinkedFolder): boolean => !folder.connected || (folder.problem !== null && !isMissing(folder))

export const linkOf = (path: string, folders: readonly LinkedFolder[]): LinkedFolder | null =>
  folders.find((folder) => path === folder.path || path.startsWith(`${folder.path}/`)) ?? null
