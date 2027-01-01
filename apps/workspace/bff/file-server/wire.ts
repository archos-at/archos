import { z } from 'zod'
import type { NameConflict } from '@/lib/documents/name-conflict-wire'

export const FILE_SERVER_PROTOCOL = 1
export const FILE_SERVER_LIMITS = {
  waitSeconds: 25,
  liveSeconds: 60,
  callsAtOnce: 8,
  resultBytes: 8_000_000,
  rows: 5000,
  readPaths: 100,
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

const holdsAName = (path: string): boolean => path.trim() !== ''
const shareName = z.string().max(200).refine(holdsAName, 'A shared folder has a name.').refine((name) => !name.includes('/'), 'A shared folder is named without slashes.')
const uniquelyNamed = (folders: readonly { name: string }[]) => new Set(folders.map(({ name }) => name)).size === folders.length

export const sharedFolderSchema = z.object({ name: shareName, saves: z.boolean().default(false), problem: z.string().max(80).nullable().default(null) })
export type SharedFolder = z.infer<typeof sharedFolderSchema>
const sharedFolders = z.array(sharedFolderSchema).max(100).refine(uniquelyNamed, 'A shared folder is named twice.')

export const readingProgressSchema = z.object({ files: count, read: count, withoutText: count, waiting: count })
export type ReadingProgress = z.infer<typeof readingProgressSchema>

export const reportedUpdateSchema = z.object({ version: text(40), state: z.enum(['coming', 'stuck', 'failed', 'by_hand']), problem: z.string().max(80).nullable().default(null), host: z.string().max(255).nullable().default(null) })
export type ReportedUpdate = z.infer<typeof reportedUpdateSchema>

export const officeResponseSchema = z.object({ organizationName: z.string() })
export type OfficeResponse = z.infer<typeof officeResponseSchema>

export const connectRequestSchema = z.object({
  protocol: z.literal(FILE_SERVER_PROTOCOL),
  code: z.string().max(60),
  machine: z.guid(),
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
  update: reportedUpdateSchema.nullable().optional(),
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
export const programUpdateSchema = z.object({ version: text(40), url: z.url(), sha256: z.string(), signature: z.string() })
export type ProgramUpdate = z.infer<typeof programUpdateSchema>
export const syncResponseSchema = z.object({ calls: z.array(fileServerCallSchema), abandoned: z.array(z.guid()), update: programUpdateSchema.nullable() })
export type SyncResponse = z.infer<typeof syncResponseSchema>

export const CALL_ERROR_CODES = ['not_found', 'refused', 'invalid', 'exists', 'unreachable', 'timeout', 'internal'] as const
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
const folderId = z.string().max(200)
const nameOrder = z.enum(['name', 'newest']).optional()

export const toolInputSchemas = {
  list: z.object({
    folder: path,
    path: path.optional(),
    depth: z.number().int().min(1).max(20).optional(),
    name_contains: z.string().max(400).optional(),
    changed_since: day.optional(),
    with_ids: z.boolean().optional(),
    id: folderId.optional(),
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
    max_count: z.number().int().min(1).max(FILE_SERVER_LIMITS.rows).optional(),
    ...page,
  }),
  read: z.object({
    folder: path,
    paths: z.array(path).min(1).max(FILE_SERVER_LIMITS.readPaths),
    pages: z.string().regex(/^\s*\d+(\s*-\s*\d+)?(\s*,\s*\d+(\s*-\s*\d+)?)*\s*$/, 'Pages are written as 3, 3-5 or 3,7,11.').max(400).optional(),
    max_characters: z.number().int().min(1).max(FILE_SERVER_LIMITS.readCharacters).optional(),
  }),
  send: z.object({ folder: path, path, max_bytes: z.number().int().min(1), fingerprint: z.boolean().optional() }),
  save: z.object({ folder: path, path, size: count, sha256: z.string() }),
} as const

const located = { path: z.string(), size: count.optional(), modified: z.string().optional() }
const someFiles = z.object({ count, paths: z.array(z.string()) })
const rows = { total: count, complete: z.boolean(), next_offset: count.nullish(), unopened: z.array(z.string()).optional() }

export const toolResultSchemas = {
  list: z.looseObject({
    entries: z.array(z.looseObject({ ...located, kind: z.enum(['folder', 'file']), files: count.optional(), id: folderId.optional() })),
    id: folderId.optional(),
    ...rows,
  }),
  glob: z.looseObject({ files: z.array(z.looseObject(located)), ...rows }),
  grep: z.looseObject({
    files: z.array(z.looseObject({ ...located, count: count.optional(), pages: z.array(count).optional(), lines: z.array(z.looseObject({ text: z.string() })).optional() })),
    ...rows,
    searched: count.optional(),
    without_text: someFiles.optional(),
    partly_read: someFiles.optional(),
    not_read_yet: someFiles.optional(),
  }),
  read: z.looseObject({
    files: z.array(z.looseObject({ ...located, pages: count.nullish(), text: z.array(z.looseObject({ text: z.string() })).optional(), cut: z.boolean().optional(), problem: z.string().optional() })),
  }),
  send: z.looseObject({ ...located, sha256: z.string().regex(/^[0-9a-f]{64}$/).optional(), problem: z.string().optional() }),
  save: z.looseObject(located),
} as const
export type ToolResult<Tool extends FileServerTool> = z.infer<(typeof toolResultSchemas)[Tool]>

export const SERVER_MOUNT = '/server/'
export const isServerPath = (candidate: string): boolean => candidate === '/server' || candidate.startsWith(SERVER_MOUNT)
export const serverPathSchema = z.string().max(PATH_CHARACTERS).refine(isServerPath, 'A path on the office’s server starts with /server/, as files-browse writes it.')

export const browseRequestSchema = z.looseObject({
  how: z.string().max(40),
  path: z.string().max(PATH_CHARACTERS).nullish(),
  paths: z.array(z.string().max(PATH_CHARACTERS)).max(FILE_SERVER_LIMITS.readPaths).nullish(),
})

export const officeSearchSchema = z.object({
  text: z.string().trim().min(1).max(400).describe('Words of the file’s name, in any order; every one has to be in it or in the name of its project. Case, accents and two-letter umlauts do not matter.'),
  projectIds: z.array(z.uuid()).min(1).max(200).optional().describe('Only these projects, from project-list. Left out: every project the person may open.'),
  limit: z.number().int().min(1).max(200).default(50),
})
export type OfficeSearchRequest = z.output<typeof officeSearchSchema>

export const fileServerParams = z.object({ serverId: z.uuid() })
export const foldersToLinkQuery = z.object({ path: z.string().max(PATH_CHARACTERS).optional() })
export const serverFileQuery = z.object({ path: serverPathSchema, viewer: z.literal('1').optional() })

export const filingPlaceQuery = z.object({ folder: serverPathSchema })

export const KEEP_PATHS = 50
export const KEEP_RUN_MAX = 5000
export const SAME_NAME = ['keep_both', 'replace', 'ask'] as const
export const keepRequestSchema = z.object({ paths: z.array(serverPathSchema).min(1).max(KEEP_PATHS), folderId: z.uuid().nullish().describe('The folder of the project a new copy goes into, null for its top level. Left out, it goes into the folder that matches its place on the server, made where the project has none.'), documentId: z.uuid().nullish().describe('Only with one path: the document of the project this file becomes the next version of.'),
  sameName: z.enum(SAME_NAME).optional().describe('What to do where another file of that name is in the folder: `keep_both` files this one beside it and is what happens unasked, `replace` makes it the next version of that document, `ask` files nothing and answers `name_taken` with the `conflict`. What the project holds under a similar name, or in another folder, is never replaced by this: `ask` answers it too (`conflict.samePlan`), else both stay. Only `documentId` makes a file the new revision of such a document.') })
export type KeepRequest = z.infer<typeof keepRequestSchema>

export interface FiledIn {
  folderId: string | null
  path: string
  isNew: boolean
}

export interface FilingPlace extends FiledIn {
  alike?: { folderId: string; path: string }
  startsTree?: boolean
}

export type KeptStatus = 'kept' | 'already_there' | 'new_version' | 'name_taken' | 'failed'
export interface KeptFile {
  path: string
  status: KeptStatus
  documentId: string | null
  name: string
  reason?: string
  problem?: string
  conflict?: NameConflict
  filedIn?: FiledIn
  sameAs?: { documentId: string; name: string }
  follows?: { documentId: string; name: string }
}
export interface KeptFiles {
  files: KeptFile[]
}

export const saveRequestSchema = z.object({
  documentId: z.uuid(),
  path: serverPathSchema,
  name: text(200).refine((name) => !/[\\/]/.test(name), 'A file name has no slashes.').optional(),
})
export type SaveRequest = z.infer<typeof saveRequestSchema>
export interface SavedFile {
  path: string
  name: string
  size: number
  modified: string | null
}

export const disconnectQuerySchema = z.object({
  forgetFolders: z.enum(['true']).optional().describe('Only when the server never comes back: also takes it off the list and forgets which project each of its folders belongs to. This cannot be undone.'),
})

const FOLDER_BYTES = 2000
const linkedFolder = z.string().max(PATH_CHARACTERS).refine(holdsAName, 'Name a folder.').refine((folder) => new TextEncoder().encode(folder).length <= FOLDER_BYTES, 'The folder’s path is too long.')
export const linkRequestSchema = z.object({ serverId: z.uuid(), folder: linkedFolder })
export type LinkRequest = z.infer<typeof linkRequestSchema>
export const linkFolderRequestSchema = linkRequestSchema.extend({
  replaces: linkedFolder.optional().describe('A linked folder of this project that is not to be found any more, and is this one now: its address and the origin of copied files stay.'),
  confirmed: z.literal(true).optional().describe('The person knows that this folder holds many projects, what they are, and that everybody in this project will be able to read all of them, and said yes. Only after a refusal with `holds_projects`.'),
})
export type LinkFolderRequest = z.infer<typeof linkFolderRequestSchema>

/** `unreachable`: the disk or drive behind the shared folder is away. `not_shared`: the office no longer shares it on the server. `missing`: it is not where it was, nor anywhere else the program looks. */
export type FolderProblem = 'unreachable' | 'not_shared' | 'missing'

export interface LinkedFolder {
  path: string
  name: string
  folder: string
  serverId: string
  serverName: string
  connected: boolean
  awaySince: string | null
  signedOff: boolean
  problem: FolderProblem | null
  saves: boolean
  linkedAt: string
}
export interface LinkedFolders {
  folders: LinkedFolder[]
}

export interface FolderRequest {
  asked: boolean
  askedOf: string[]
}

export type MissingFolder = 'may_link' | 'may_ask' | 'asked'

export interface ServerInProject {
  folders: LinkedFolder[]
  missing: MissingFolder | null
  mayLink: boolean
}

export interface ProjectFolders extends LinkedFolders {
  mayKeep: boolean
}

export type ServerUpdate = Omit<ReportedUpdate, 'state'> & { state: ReportedUpdate['state'] | 'current' }

export interface FileServerView {
  id: string
  name: string
  platform: FileServerPlatform
  version: string
  connected: boolean
  signedOff: boolean
  connectedAt: string
  connectedBy: string | null
  lastSeenAt: string
  folders: SharedFolder[]
  reading: ReadingProgress | null
  update: ServerUpdate | null
  links: { projectId: string; projectName: string; folder: string; missing: boolean }[]
}

export interface FileServerInstaller {
  system: FileServerPlatform
  version: string
  href: string | null
  systemWarns: boolean
  script: { url: string; sha256: string } | null
}

export interface FileServerOffer {
  installers: FileServerInstaller[]
  containerImage: string | null
}

export interface FileServerInvitation extends FileServerOffer {
  organizationName: string
  invitedBy: { name: string | null; email: string }
  expiresAt: string
}

export const LINK_USED = 'link_used'

export interface OpenInvitation {
  id: string
  madeBy: string | null
  expiresAt: string
}

export interface FileServersView extends FileServerOffer {
  servers: FileServerView[]
  invitations: OpenInvitation[]
}

export const invitationParams = z.object({ invitationId: z.string().regex(/^[0-9a-f]{64}$/) })

export const codeRequestSchema = z.object({ asLink: z.boolean().default(false) })
export type CodeRequest = z.infer<typeof codeRequestSchema>

export interface FileServerCode {
  code: string
  expiresAt: string
}

export interface LikelyProject {
  projectId: string
  projectName: string
  score: number
  because: 'number' | 'name'
  sure: boolean
}

export interface FolderToLink {
  folder: string
  name: string
  files: number | null
  modified: string | null
  linkedTo: { projectId: string; projectName: string }[]
  likely: LikelyProject[]
  holds: number | null
}

export const HOLDS_PROJECTS = 'holds_projects'

export interface HeldProjects {
  folders: number
  files: number | null
  names: string[]
}

/** On a file row of `/server/`: the document of the project this file was filed as. `newer` only where that is certain, `differs` where the row alone does not say that both are the same. */
export interface InProject {
  document_id: string
  newer: boolean
  differs?: true
}

export interface ServerOrigin {
  serverName: string
  path: string
  at: string | null
  modified: string
  keptAt: string
  keptBy: string
  versionId: string | null
}

export interface ServerStanding {
  state: 'same' | 'newer' | 'behind' | 'differs' | 'gone'
  modified: string | null
  likely: { path: string; modified: string; newer: boolean } | null
}
export interface OriginNow {
  origin: ServerOrigin | null
  standing: ServerStanding | null
  away?: true
  sawEveryAlike?: true
  alike?: { path: string; modified: string; newer: boolean; perhapsNewer?: true; differs: boolean }[]
}

export interface OfficeServerHit {
  projectId: string
  projectName: string
  path: string
  size?: number
  modified?: string
  in_project?: InProject
}

export interface UnsearchedProject {
  projectId: string
  projectName: string
  because: 'away' | 'late'
}

export interface OfficeServerAnswer {
  projects: number
  hits: OfficeServerHit[]
  total: number
  unsearched: UnsearchedProject[]
}

export interface ServerCopied {
  documentId: string
  name: string
  projectId: string
  projectName: string
  path: string
  copiedBy: string | null
  copiedAt: string
  stays?: true
}
export interface CopiesToDelete {
  projects: { projectId: string; projectName: string; documentIds: string[] }[]
  stay: number
}
export interface ServerCopies {
  copies: ServerCopied[]
  complete: boolean
  toDelete?: CopiesToDelete
}

export interface NewerOnServer {
  documentId: string
  name: string
  path: string
  modified: string
  isNextIndex: boolean
  changed?: string
}

export interface FoldersToLink {
  serverId: string
  serverName: string
  path: string
  folders: FolderToLink[]
  files: string[]
  missing: string[]
  complete: boolean
}
