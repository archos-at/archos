import type { ContinueKeepRun, KeepPlan, KeepRunView, StartKeepRun } from '@/lib/file-server/keep-runs/types'
import type { FolderLink, LinkedAtOnce } from '@/lib/file-server/folder-links'
import type {
  CodeRequest,
  FileServerCode,
  FileServerInvitation,
  FileServersView,
  FilingPlace,
  FolderRequest,
  FoldersToLink,
  InProject,
  KeepRequest,
  KeptFiles,
  LinkedFolders,
  ProjectFolders,
  LinkFolderRequest,
  LinkRequest,
  NewerOnServer,
  OfficeServerAnswer,
  OriginNow,
  ServerCopies,
} from '@/lib/file-server/wire'
import { refusalOf } from './api-error'

const SERVERS_PATH = '/api/organization/file-servers'
const projectPath = (projectId: string): string => `/api/projects/${encodeURIComponent(projectId)}`

interface Asked {
  method?: string
  body?: unknown
  headers?: Record<string, string>
  signal?: AbortSignal
}

async function request(path: string, { method, body, headers, signal }: Asked = {}): Promise<Response> {
  const response = await fetch(path, {
    method,
    signal,
    ...(body === undefined ? { headers } : { headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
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
  in_project?: InProject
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
  /** Files below `path` whose name holds this, the newest first, instead of what lies directly in it. */
  nameContains?: string
  limit?: number
  offset?: number
}

const PAGE = 200
const BELOW = 20

export const listFileServers = (signal?: AbortSignal): Promise<FileServersView> => read(SERVERS_PATH, { signal })

export const createServerCode = (asked: Partial<CodeRequest> = {}): Promise<FileServerCode> => read(SERVERS_PATH, { method: 'POST', body: asked })

export const readInvitation = (code: string, signal?: AbortSignal): Promise<FileServerInvitation> => read('/api/file-server/invitation', { signal, headers: { Authorization: `Bearer ${code}` } })

export async function withdrawInvitation(invitationId: string): Promise<void> {
  await request(`${SERVERS_PATH}/invitations/${encodeURIComponent(invitationId)}`, { method: 'DELETE' })
}

export async function disconnectFileServer(serverId: string): Promise<void> {
  await request(`${SERVERS_PATH}/${encodeURIComponent(serverId)}`, { method: 'DELETE' })
}

export async function removeFileServer(serverId: string): Promise<void> {
  await request(`${SERVERS_PATH}/${encodeURIComponent(serverId)}?forgetFolders=true`, { method: 'DELETE' })
}

export const listFoldersToLink = (serverId: string, path: string, signal?: AbortSignal): Promise<FoldersToLink> =>
  read(`${SERVERS_PATH}/${encodeURIComponent(serverId)}/folders?${new URLSearchParams({ path }).toString()}`, { signal })

export const listServerCopies = (serverId: string, signal?: AbortSignal): Promise<ServerCopies> => read(`${SERVERS_PATH}/${encodeURIComponent(serverId)}/copies`, { signal })

export const listLinkedFolders = (projectId: string, signal?: AbortSignal): Promise<ProjectFolders> =>
  read(`${projectPath(projectId)}/server-folders`, { signal })

export const askForServerFolder = (projectId: string): Promise<FolderRequest> => read(`${projectPath(projectId)}/server-folders/request`, { method: 'POST' })

export const linkServerFolder = (projectId: string, link: LinkFolderRequest): Promise<LinkedFolders> =>
  read(`${projectPath(projectId)}/server-folders`, { method: 'PUT', body: link })

export const linkServerFolders = (serverId: string, links: readonly FolderLink[]): Promise<LinkedAtOnce> =>
  read(`${SERVERS_PATH}/${encodeURIComponent(serverId)}/links`, { method: 'POST', body: { links } })

export const unlinkServerFolder = (projectId: string, link: LinkRequest): Promise<LinkedFolders> =>
  read(`${projectPath(projectId)}/server-folders`, { method: 'DELETE', body: link })

export const listServerFiles = (projectId: string, { path, nameContains, limit = PAGE, offset }: ServerQuestion, signal?: AbortSignal): Promise<ServerListing> =>
  read(`${projectPath(projectId)}/server-files/browse`, {
    method: 'POST',
    signal,
    body: {
      how: 'list',
      path,
      limit,
      ...(nameContains ? { name_contains: nameContains, depth: BELOW, sort: 'newest' } : {}),
      ...(offset ? { offset } : {}),
    },
  })

export const searchOfficeServer = (asked: { text: string; projectIds?: string[] }, signal?: AbortSignal): Promise<OfficeServerAnswer> =>
  read('/api/search/office-server', { method: 'POST', body: asked, signal })

/** One file as the server has it now, or null where it lies no more. */
export async function findServerFile(projectId: string, path: string, signal?: AbortSignal): Promise<ServerEntry | null> {
  const cut = path.lastIndexOf('/')
  const { entries } = await read<ServerListing>(`${projectPath(projectId)}/server-files/browse`, {
    method: 'POST',
    signal,
    body: { how: 'list', path: path.slice(0, cut), name_contains: path.slice(cut + 1), depth: 1, limit: PAGE },
  })
  const wanted = path.normalize('NFC')
  return entries.find((entry) => entry.kind === 'file' && entry.path.normalize('NFC') === wanted) ?? null
}

export interface ServerFileText {
  text: string
  cut: boolean
}

const TEXT_SHOWN = 20_000

export async function readServerFileText(projectId: string, path: string, signal?: AbortSignal): Promise<ServerFileText | null> {
  const { files } = await read<{ files: { text?: { text: string }[]; cut?: boolean }[] }>(`${projectPath(projectId)}/server-files/browse`, { method: 'POST', signal, body: { how: 'read', path, max_characters: TEXT_SHOWN } })
  const text = (files[0]?.text ?? []).map((page) => page.text.trim()).filter(Boolean).join('\n\n')
  return text ? { text, cut: files[0]?.cut ?? false } : null
}

/** The document of the project that was copied from this place, whether or not the file still lies there. */
export async function copyOfServerFile(projectId: string, path: string, signal?: AbortSignal): Promise<string | null> {
  const { files } = await read<{ files: { in_project?: InProject }[] }>(`${projectPath(projectId)}/server-files/browse`, { method: 'POST', signal, body: { how: 'read', path, max_characters: 1 } })
  return files[0]?.in_project?.document_id ?? null
}

export const fileIntoProject = (projectId: string, keep: KeepRequest): Promise<KeptFiles> =>
  read(`${projectPath(projectId)}/server-files/keep`, { method: 'POST', body: keep })

const keepRunPath = (projectId: string, runId: string): string => `${projectPath(projectId)}/server-files/keep-runs/${encodeURIComponent(runId)}`

export const askKeepPlan = (projectId: string, folder: string): Promise<KeepPlan> => read(`${projectPath(projectId)}/server-files/keep-plan?${new URLSearchParams({ folder }).toString()}`)

export const listKeepRuns = (projectId: string): Promise<{ runs: KeepRunView[] }> => read(`${projectPath(projectId)}/server-files/keep-runs`)

export const startKeepRun = (projectId: string, asked: StartKeepRun): Promise<KeepRunView> => read(`${projectPath(projectId)}/server-files/keep-runs`, { method: 'POST', body: asked })

export const readKeepRun = (projectId: string, runId: string, after: number): Promise<KeepRunView> => read(`${keepRunPath(projectId, runId)}?${new URLSearchParams({ after: String(after) }).toString()}`)

export const continueKeepRun = (projectId: string, runId: string, asked: ContinueKeepRun): Promise<KeepRunView> => read(`${keepRunPath(projectId, runId)}/continue`, { method: 'POST', body: asked })

export const stopKeepRun = (projectId: string, runId: string): Promise<KeepRunView> => read(`${keepRunPath(projectId, runId)}/stop`, { method: 'POST' })

export async function forgetKeepRun(projectId: string, runId: string): Promise<void> {
  await request(keepRunPath(projectId, runId), { method: 'DELETE' })
}

export const askFilingPlace = (projectId: string, folder: string, signal?: AbortSignal): Promise<FilingPlace> =>
  read(`${projectPath(projectId)}/server-files/destination?${new URLSearchParams({ folder }).toString()}`, { signal })

export const askNewerOnServer = (projectId: string, signal?: AbortSignal): Promise<{ documents: NewerOnServer[] }> =>
  read(`${projectPath(projectId)}/server-files/newer`, { method: 'POST', signal })

export const askServerOrigin = (documentId: string, signal?: AbortSignal): Promise<OriginNow> =>
  read(`/api/documents/${encodeURIComponent(documentId)}/server-origin`, { method: 'POST', signal })

export const serverFileHref = (projectId: string, path: string): string =>
  `${projectPath(projectId)}/server-files/content?${new URLSearchParams({ path }).toString()}`

export const serverFileShownHref = (projectId: string, path: string): string => `${serverFileHref(projectId, path)}&viewer=1`
