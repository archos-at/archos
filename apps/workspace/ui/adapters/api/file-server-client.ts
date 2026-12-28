import type { FolderLink, LinkedAtOnce } from '@/lib/file-server/folder-links'
import type {
  FileServerCode,
  FileServersView,
  FoldersToLink,
  KeepRequest,
  KeptFiles,
  LinkedFolders,
  LinkRequest,
} from '@/lib/file-server/wire'
import { refusalOf } from './api-error'

const SERVERS_PATH = '/api/organization/file-servers'
const projectPath = (projectId: string): string => `/api/projects/${encodeURIComponent(projectId)}`

interface Asked {
  method?: string
  body?: unknown
  signal?: AbortSignal
}

async function request(path: string, { method, body, signal }: Asked = {}): Promise<Response> {
  const response = await fetch(path, {
    method,
    signal,
    ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  })
  if (response.ok) return response
  throw await refusalOf(response, 'File server request failed')
}

const read = async <T>(path: string, asked?: Asked): Promise<T> => (await (await request(path, asked)).json()) as T

export interface ServerEntry {
  path: string
  kind: 'folder' | 'file'
  files?: number
  size?: number
  modified?: string
}

export interface ServerListing {
  entries: ServerEntry[]
  total: number
  complete: boolean
  next_offset?: number | null
  unopened?: string[]
}

export interface ServerQuestion {
  path: string
  /** Files below `path` whose name holds this, instead of what lies directly in it. */
  nameContains?: string
  offset?: number
}

const PAGE = 200
const BELOW = 20

export const listFileServers = (signal?: AbortSignal): Promise<FileServersView> => read(SERVERS_PATH, { signal })

export const createServerCode = (): Promise<FileServerCode> => read(SERVERS_PATH, { method: 'POST' })

export async function disconnectFileServer(serverId: string): Promise<void> {
  await request(`${SERVERS_PATH}/${encodeURIComponent(serverId)}`, { method: 'DELETE' })
}

export const listFoldersToLink = (serverId: string, path: string, signal?: AbortSignal): Promise<FoldersToLink> =>
  read(`${SERVERS_PATH}/${encodeURIComponent(serverId)}/folders?${new URLSearchParams({ path }).toString()}`, { signal })

export const listLinkedFolders = (projectId: string, signal?: AbortSignal): Promise<LinkedFolders> =>
  read(`${projectPath(projectId)}/server-folders`, { signal })

export const linkServerFolder = (projectId: string, link: LinkRequest): Promise<LinkedFolders> =>
  read(`${projectPath(projectId)}/server-folders`, { method: 'PUT', body: link })

export const linkServerFolders = (serverId: string, links: readonly FolderLink[]): Promise<LinkedAtOnce> =>
  read(`${SERVERS_PATH}/${encodeURIComponent(serverId)}/links`, { method: 'POST', body: { links } })

export const unlinkServerFolder = (projectId: string, link: LinkRequest): Promise<LinkedFolders> =>
  read(`${projectPath(projectId)}/server-folders`, { method: 'DELETE', body: link })

export const listServerFiles = (projectId: string, { path, nameContains, offset }: ServerQuestion, signal?: AbortSignal): Promise<ServerListing> =>
  read(`${projectPath(projectId)}/server-files/browse`, {
    method: 'POST',
    signal,
    body: {
      how: 'list',
      path,
      limit: PAGE,
      ...(nameContains ? { name_contains: nameContains, depth: BELOW } : {}),
      ...(offset ? { offset } : {}),
    },
  })

export const keepServerFiles = (projectId: string, keep: KeepRequest): Promise<KeptFiles> =>
  read(`${projectPath(projectId)}/server-files/keep`, { method: 'POST', body: keep })

export const serverFileHref = (projectId: string, path: string): string =>
  `${projectPath(projectId)}/server-files/content?${new URLSearchParams({ path }).toString()}`
