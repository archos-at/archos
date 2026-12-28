import { z } from 'zod'

export const FILE_SERVER_PROTOCOL = 1
export const FILE_SERVER_LIMITS = {
  waitSeconds: 25,
  liveSeconds: 60,
  callsAtOnce: 8,
  resultBytes: 8_000_000,
  rows: 5000,
  readPaths: 100,
  sendPaths: 50,
  readCharacters: 4_000_000,
  codeMinutes: 60,
} as const

export const FILE_SERVER_PLATFORMS = ['windows', 'macos', 'linux'] as const
export type FileServerPlatform = (typeof FILE_SERVER_PLATFORMS)[number]

const text = (max: number) => z.string().trim().min(1).max(max)
const moment = z.string().datetime({ offset: true })
const count = z.number().int().min(0)
const PATH_CHARACTERS = 4000
const NOT_STORABLE = /\u0000/g

function storable(value: unknown): unknown {
  if (typeof value === 'string') return value.replace(NOT_STORABLE, '').toWellFormed()
  if (Array.isArray(value)) return value.map(storable)
  if (value === null || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value).map(([key, inner]) => [storable(key), storable(inner)]))
}

/** What the program sends, without the characters Postgres refuses in text and jsonb. */
export const fromProgram = <Schema extends z.ZodType>(schema: Schema) => z.preprocess(storable, schema)

const shareName = text(200).refine((name) => !/[\\/]/.test(name), 'A shared folder is named without slashes.')
const uniquelyNamed = (folders: readonly { name: string }[]) => new Set(folders.map(({ name }) => name)).size === folders.length

export const sharedFolderSchema = z.object({ name: shareName, saves: z.boolean().default(false), problem: z.string().max(80).nullable().default(null) })
export type SharedFolder = z.infer<typeof sharedFolderSchema>
const sharedFolders = z.array(sharedFolderSchema).max(100).refine(uniquelyNamed, 'A shared folder is named twice.')

export const readingProgressSchema = z.object({ files: count, read: count, withoutText: count, waiting: count })
export type ReadingProgress = z.infer<typeof readingProgressSchema>

export const connectRequestSchema = z.object({
  protocol: z.literal(FILE_SERVER_PROTOCOL),
  code: z.string().max(60),
  name: text(120),
  platform: z.enum(FILE_SERVER_PLATFORMS),
  version: text(40),
  folders: sharedFolders,
})
export type ConnectRequest = z.infer<typeof connectRequestSchema>
export const connectResponseSchema = z.object({ token: z.string(), organizationName: z.string().nullable() })
export type ConnectResponse = z.infer<typeof connectResponseSchema>

export const syncRequestSchema = z.object({
  protocol: z.literal(FILE_SERVER_PROTOCOL),
  version: text(40),
  waitSeconds: z.number().min(0).max(FILE_SERVER_LIMITS.waitSeconds),
  free: z.number().int().min(0).max(FILE_SERVER_LIMITS.callsAtOnce),
  workingOn: z.array(z.guid()).max(FILE_SERVER_LIMITS.callsAtOnce * 4).default([]),
  folders: sharedFolders,
  reading: readingProgressSchema.nullable().default(null),
})
export type SyncRequest = z.infer<typeof syncRequestSchema>

export const FILE_SERVER_TOOLS = ['list', 'glob', 'grep', 'read', 'send', 'save'] as const
export type FileServerTool = (typeof FILE_SERVER_TOOLS)[number]

export const fileServerCallSchema = z.object({
  id: z.guid(),
  name: z.enum(FILE_SERVER_TOOLS),
  arguments: z.record(z.string(), z.unknown()),
  deadlineAt: moment,
})
export type FileServerCallRequest = z.infer<typeof fileServerCallSchema>
/** A newer program, as contracts/file-server-release.json says. The program checks it against its own pinned keys. */
export const programUpdateSchema = z.object({ version: text(40), url: z.url(), sha256: z.string(), signature: z.string() })
export type ProgramUpdate = z.infer<typeof programUpdateSchema>
export const syncResponseSchema = z.object({ calls: z.array(fileServerCallSchema), update: programUpdateSchema.nullable() })
export type SyncResponse = z.infer<typeof syncResponseSchema>

export const CALL_ERROR_CODES = ['not_found', 'refused', 'invalid', 'exists', 'unreachable', 'timeout', 'internal'] as const
export type CallErrorCode = (typeof CALL_ERROR_CODES)[number]
export const callErrorSchema = z.object({ code: z.enum(CALL_ERROR_CODES), message: z.string().max(2000) })
export type CallError = z.infer<typeof callErrorSchema>

export const callResultSchema = z.discriminatedUnion('outcome', [
  z.object({ outcome: z.literal('completed'), result: z.record(z.string(), z.unknown()) }),
  z.object({ outcome: z.literal('failed'), error: callErrorSchema }),
])
export type CallResult = z.infer<typeof callResultSchema>

const page = { offset: count.optional(), limit: z.number().int().min(1).max(FILE_SERVER_LIMITS.rows).optional() }
const path = z.string().max(PATH_CHARACTERS)
const day = z.union([z.string().date(), moment])
const nameOrder = z.enum(['name', 'newest']).optional()

export const toolInputSchemas = {
  list: z.object({
    folder: path,
    path: path.optional(),
    depth: z.number().int().min(1).max(20).optional(),
    name_contains: z.string().max(400).optional(),
    changed_since: day.optional(),
    sort: nameOrder,
    ...page,
  }),
  glob: z.object({ folder: path, pattern: text(1000), path: path.optional(), sort: nameOrder, ...page }),
  grep: z.object({
    folder: path,
    pattern: z.string().min(1).max(1000),
    path: path.optional(),
    glob: z.string().max(1000).optional(),
    mode: z.enum(['exact', 'regex']).optional(),
    output_mode: z.enum(['files_with_matches', 'content', 'count']).optional(),
    context: z.number().int().min(0).max(3).optional(),
    max_count: z.number().int().min(1).optional(),
    ...page,
  }),
  read: z.object({
    folder: path,
    paths: z.array(path).min(1).max(FILE_SERVER_LIMITS.readPaths),
    pages: z.string().regex(/^\s*\d+(\s*-\s*\d+)?(\s*,\s*\d+(\s*-\s*\d+)?)*\s*$/, 'Pages are written as 3, 3-5 or 3,7,11.').max(400).optional(),
    max_characters: z.number().int().min(1).max(FILE_SERVER_LIMITS.readCharacters).optional(),
  }),
  send: z.object({
    folder: path,
    files: z.array(z.object({ path, index: count })).min(1).max(FILE_SERVER_LIMITS.sendPaths),
    max_bytes: z.number().int().min(1),
  }),
  save: z.object({ folder: path, path, index: count, size: count, sha256: z.string() }),
} as const

const located = { path: z.string(), size: count.optional(), modified: z.string().optional() }
const someFiles = z.object({ count, paths: z.array(z.string()) })
const rows = { total: count, complete: z.boolean(), next_offset: count.nullish(), unopened: z.array(z.string()).optional() }

/** What a tool answers. Anything more the program says goes through as it came. */
export const toolResultSchemas = {
  list: z.looseObject({
    entries: z.array(z.looseObject({ ...located, kind: z.enum(['folder', 'file']), files: count.optional() })),
    ...rows,
  }),
  glob: z.looseObject({ files: z.array(z.looseObject(located)), ...rows }),
  grep: z.looseObject({
    files: z.array(z.looseObject({ ...located, count: count.optional(), pages: z.array(count).optional(), lines: z.array(z.looseObject({ text: z.string() })).optional() })),
    ...rows,
    searched: count.optional(),
    without_text: someFiles.optional(),
    not_read_yet: someFiles.optional(),
  }),
  read: z.looseObject({
    files: z.array(z.looseObject({ ...located, pages: count.nullish(), text: z.array(z.looseObject({ text: z.string() })).optional(), cut: z.boolean().optional(), problem: z.string().optional() })),
  }),
  send: z.looseObject({
    files: z.array(z.looseObject({ ...located, index: count, sha256: z.string().regex(/^[0-9a-f]{64}$/).optional(), problem: z.string().optional() })),
  }),
  save: z.looseObject(located),
} as const
export type ToolResult<Tool extends FileServerTool> = z.infer<(typeof toolResultSchemas)[Tool]>

export const SERVER_MOUNT = '/server/'
export const isServerPath = (candidate: string): boolean => candidate === '/server' || candidate.startsWith(SERVER_MOUNT)
export const serverPathSchema = z.string().max(PATH_CHARACTERS).refine(isServerPath, 'A path on the office’s server starts with /server/, as files-browse writes it.')

/** The question of files-browse about `/server/…`. What the mount cannot do is refused by the service, in words. */
export const browseRequestSchema = z.looseObject({
  how: z.string().max(40),
  path: z.string().max(PATH_CHARACTERS).nullish(),
  paths: z.array(z.string().max(PATH_CHARACTERS)).max(FILE_SERVER_LIMITS.readPaths).nullish(),
})
export type BrowseRequest = z.infer<typeof browseRequestSchema>

export const fileServerParams = z.object({ serverId: z.uuid() })
export const foldersToLinkQuery = z.object({ path: z.string().max(PATH_CHARACTERS).optional() })
export const serverFileQuery = z.object({ path: serverPathSchema })

export const KEEP_PATHS = 50
export const keepRequestSchema = z.object({ paths: z.array(serverPathSchema).min(1).max(KEEP_PATHS), folderId: z.uuid().nullish() })
export type KeepRequest = z.infer<typeof keepRequestSchema>

export type KeptStatus = 'kept' | 'already_there' | 'new_version' | 'failed'
export interface KeptFile {
  path: string
  status: KeptStatus
  documentId: string | null
  name: string
  /** With `failed` why; otherwise what was unusual, such as another name because this one was taken. */
  reason?: string
}
export interface KeptFiles {
  files: KeptFile[]
}

export const saveRequestSchema = z.object({
  documentId: z.uuid(),
  /** The folder on the server, `/server/…`. */
  path: serverPathSchema,
  /** Under this name instead of the document's own. */
  name: text(200).refine((name) => !/[\\/]/.test(name), 'A file name has no slashes.').optional(),
})
export type SaveRequest = z.infer<typeof saveRequestSchema>
export interface SavedFile {
  path: string
  name: string
  size: number
  modified: string | null
}

const FOLDER_BYTES = 2000
export const linkRequestSchema = z.object({
  serverId: z.uuid(),
  folder: text(PATH_CHARACTERS).refine((folder) => new TextEncoder().encode(folder).length <= FOLDER_BYTES, 'The folder’s path is too long.'),
})
export type LinkRequest = z.infer<typeof linkRequestSchema>

/** `unreachable`: the disk or drive behind the shared folder is away. `not_shared`: the office no longer shares it on the server. */
export type FolderProblem = 'unreachable' | 'not_shared'

export interface LinkedFolder {
  /** `/server/<name>`, the way files-browse reaches it. */
  path: string
  name: string
  /** Where it lies on the server: the shared folder's name, then the way below it. */
  folder: string
  serverId: string
  serverName: string
  connected: boolean
  /** Since when the server or the shared folder is out of reach. */
  awaySince: string | null
  /** Why this folder cannot be read though the server answers. */
  problem: FolderProblem | null
  /** The office allowed new files to be saved here. */
  saves: boolean
  linkedAt: string
}
export interface LinkedFolders {
  folders: LinkedFolder[]
}

export interface FileServerView {
  id: string
  name: string
  platform: FileServerPlatform
  version: string
  connected: boolean
  connectedAt: string
  lastSeenAt: string
  folders: SharedFolder[]
  reading: ReadingProgress | null
  links: { projectId: string; projectName: string; folder: string }[]
}

export interface FileServerInstaller {
  system: FileServerPlatform
  version: string
  /** The workspace's own address, `/api/file-server/installer/<system>`. */
  href: string
  /** The public address of the script an administrator's one line downloads, and its checksum. Null when the release has none. */
  script: { url: string; sha256: string } | null
}

export interface FileServersView {
  servers: FileServerView[]
  installers: FileServerInstaller[]
}

export interface FileServerCode {
  code: string
  expiresAt: string
}

export interface LikelyProject {
  projectId: string
  projectName: string
  /** 0 to 1. */
  score: number
}

export interface FolderToLink {
  /** What `linkFolder` takes: the shared folder's name, then the way below it. */
  folder: string
  name: string
  files: number | null
  modified: string | null
  linkedTo: { projectId: string; projectName: string }[]
  likely: LikelyProject[]
}

/** Where a document of the project came from, for its details. */
export interface ServerOrigin {
  serverName: string
  /** The shared folder's name, then the way below it. */
  path: string
  modified: string
  keptAt: string
  keptBy: string
  versionId: string | null
}

export interface FoldersToLink {
  serverId: string
  serverName: string
  /** Empty at the top, where the shared folders are. */
  path: string
  folders: FolderToLink[]
  complete: boolean
}
