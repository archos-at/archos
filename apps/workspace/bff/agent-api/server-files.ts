import 'server-only'

import type { CallToolResult } from '@modelcontextprotocol/server'
import { ApiError } from '@/lib/api/errors'
import { configuredAppOrigin } from '@/lib/app-origin'
import type { AuthorizedSession } from '@/lib/auth/types'
import { CHAT_PERMISSIONS } from '@/lib/authz/chat'
import { featureDisabledProblem } from '@/lib/authz/feature-disabled'
import { FEATURE_FLAGS, isFileServerEnabled } from '@/lib/authz/feature-flags'
import { requireProjectAccess } from '@/lib/authz/projects'
import { withTenant } from '@/lib/db/tenant-context'
import { type ServerQuestion, browseServer, linkedFolders, stageServerFile } from '@/lib/file-server/service'
import { SERVER_MOUNT, isServerPath } from '@/lib/file-server/wire'
import { quoteHref } from '@/lib/passage-check/quote-href'
import { serverHref } from '@/shared/navigation/server-href'
import type { BackendOperation } from './backend-operations'
import { otherProjectRefusal, projectUseRefusal, refusal } from './backend-refusal'
import { said, withRecords } from './discovery-results'
import type { OperationResult } from './dispatch'
import { EVIDENCE_KEY, MAX_EVIDENCE_CHARS } from './evidence-record'
import { isRecord } from './json-record'
import type { AgentPrincipal } from './principal'
import { type Asked, printServerAnswer, printServerMounts } from './print'
import { SHELF_WORD } from './shelf-word'

type Given = Readonly<Record<string, unknown>>

interface OfServer {
  readonly op: Pick<BackendOperation, 'name' | 'inputSchema'>
  readonly principal: Pick<AgentPrincipal, 'credential' | 'projectId' | 'session'>
  readonly named: string | undefined
  readonly signal?: AbortSignal
  readonly withinMs?: number
}

const pathsOf = ({ path, paths }: Given): string[] => [path, ...(Array.isArray(paths) ? paths : [])].filter((each): each is string => typeof each === 'string' && each.trim() !== '')

const onServer = (path: unknown): path is string => typeof path === 'string' && isServerPath(path)

export const asksServer = (input: Given): boolean => pathsOf(input).some(onServer) || Array.isArray(input.paths) || input.changed_since !== undefined

export function withImpliedHow(input: Record<string, unknown>): Record<string, unknown> {
  if (input.how !== undefined || input.pattern !== undefined || !asksServer(input)) return input
  const isFile = Array.isArray(input.paths) || /\.[^./ ]{1,5}$/.test(String(input.path ?? ''))
  return { ...input, how: isFile ? 'read' : 'list' }
}

export const looksOnServer = (input: Given): boolean => onServer(input.document)

export const asksForMounts = ({ how, path }: Given): boolean => how === 'list' && typeof path === 'string' && path.trim() === '/'

export const ON_SERVER_KEY = 'on_server'

export type ServerUse = 'read' | 'kept'

const saysLines = (answered: unknown): boolean => isRecord(answered) && rowsOf(answered.files).some(({ lines }) => rowsOf(lines).length > 0)

export function serverUseOf(operation: string, given: unknown, answered?: unknown): ServerUse | null {
  const input = isRecord(given) ? given : {}
  if (operation === 'document-upload') return input.as === 'server' ? 'kept' : null
  if (operation === 'document-look') return looksOnServer(input) ? 'read' : null
  if (operation !== 'files-browse') return null
  if (!asksServer(input)) return isRecord(answered) && saysLines(answered[ON_SERVER_KEY]) ? 'read' : null
  return input.how === 'read' || input.output_mode === 'content' ? 'read' : null
}

const NOT_ALL_ON_SERVER = `\`paths\` and \`changed_since\` ask the office’s server, each path under ${SERVER_MOUNT}. Read any other document by its own \`path\`, and find newer ones with \`added_since\`.`

const NEEDS_PROJECT = (name: string) => `${name} reaches ${SERVER_MOUNT} for one project, the one its folders are linked to: pass projectId (from project-list).`

async function inProject<T>({ op: { name }, principal, named }: OfServer, run: (session: AuthorizedSession, projectId: string) => Promise<T>): Promise<{ value: T } | { refused: OperationResult }> {
  const { session } = principal
  if (!isFileServerEnabled(session)) return { refused: { status: 403, ok: false, body: featureDisabledProblem(FEATURE_FLAGS.fileServer) } }
  const own = principal.credential === 'turn' ? (principal.projectId ?? null) : undefined
  if (own !== undefined && named && named !== own) return { refused: otherProjectRefusal(name, own) }
  const projectId = named ?? own
  if (!projectId) return { refused: refusal(400, 'project_required', NEEDS_PROJECT(name)) }
  try {
    return await withTenant({ organizationId: session.organizationId, userId: session.userId }, async () => {
      if (!(await mayUse(session, projectId))) return { refused: projectUseRefusal() }
      return { value: await run(session, projectId) }
    })
  } catch (error) {
    if (error instanceof ApiError) return { refused: refusal(error.status, error.code, error.message, error.details) }
    throw error
  }
}

async function mayUse(session: AuthorizedSession, projectId: string): Promise<boolean> {
  try {
    await requireProjectAccess(session, projectId, CHAT_PERMISSIONS)
    return true
  } catch (error) {
    if (error instanceof ApiError && (error.status === 403 || error.status === 404)) return false
    throw error
  }
}

const DOOR_ONLY: ReadonlySet<string> = new Set(['projectId', 'idempotencyKey'])

const defaultOf = (op: OfServer['op'], key: string): unknown => {
  const field = op.inputSchema.properties?.[key]
  return isRecord(field) ? field.default : undefined
}

const LISTED_AT_ONCE = 1000

function questionOf({ op }: OfServer, input: Given): ServerQuestion {
  const asked = Object.entries(input).filter(
    ([key, value]) => !DOOR_ONLY.has(key) && value !== null && value !== undefined && value !== defaultOf(op, key) && !(key === SHELF_WORD && value === 'project'),
  )
  const lists = input.how === 'list' || input.how === 'glob'
  const paths = Array.isArray(input.paths) && input.path === SERVER_MOUNT ? { path: undefined } : {}
  return { ...(lists ? { limit: LISTED_AT_ONCE } : {}), ...Object.fromEntries(asked), ...paths, how: input.how as ServerQuestion['how'] }
}

const addressOf = (projectId: string, { path, in_project: filed, text }: Given): string => {
  const origin = configuredAppOrigin() ?? ''
  const page = Number(rowsOf(text)[0]?.page ?? 1)
  if (isRecord(filed) && filed.newer !== true && filed.differs !== true) return origin + quoteHref({ id: String(filed.document_id), projectId }, { page })
  return `${origin}${serverHref(projectId, String(path))}?page=${page}`
}

function evenly(input: Given, body: Given, projectId: string): Given {
  if (!Array.isArray(body.files)) return body
  const files = rowsOf(body.files)
  if (input.how === 'read') return { ...body, files: files.map((row) => ({ ...row, text: row.text ?? [], ...(row.problem === 'not_found' ? {} : { url: addressOf(projectId, row) }) })) }
  return input.output_mode === 'content' ? { ...body, files: files.map((row) => ({ ...row, lines: row.lines ?? [] })) } : body
}

const TWO_SEARCHES_MS = 10_000
const HAS_PATTERN_SIGNS = /[|*+?^$\\[\](){}]/

/** Wording that stands nowhere and is written as a pattern is searched as one, unless the call says how it is meant or the first search took long. */
async function browsed(session: AuthorizedSession, projectId: string, of: OfServer, input: Given): Promise<Given> {
  const question = questionOf(of, input)
  const startedAt = Date.now()
  const found: Given = await browseServer(session, projectId, question, of.signal, of.withinMs)
  if (question.how !== 'grep' || typeof input.mode === 'string' || found.total !== 0 || !HAS_PATTERN_SIGNS.test(String(input.pattern))) return found
  const took = Date.now() - startedAt
  const left = (of.withinMs ?? TWO_SEARCHES_MS) - took
  const matched: Given | null = left > took ? await browseServer(session, projectId, { ...question, mode: 'regex' }, of.signal, left).catch(() => null) : null
  if (matched === null) return { ...found, mode: 'exact' }
  return matched.total !== 0 ? { ...matched, mode: 'regex' } : found
}

export async function askServer(of: OfServer, input: Given): Promise<OperationResult> {
  if (!pathsOf(input).every(onServer)) return refusal(400, 'invalid_input', NOT_ALL_ON_SERVER)
  const answered = await inProject(of, async (session, projectId) => evenly(input, await browsed(session, projectId, of, input), projectId))
  return 'refused' in answered ? answered.refused : { status: 200, ok: true, body: answered.value }
}

/** The look of a file on the server is the look of a file waiting to be filed: it is brought here for the hour and kept nowhere. */
export async function stagedForLook(of: OfServer, { document, ...rest }: Given): Promise<{ input: Record<string, unknown> } | { refused: OperationResult }> {
  const path = String(document)
  const staged = await inProject(of, (session, projectId) => stageServerFile(session, projectId, path, of.signal))
  return 'refused' in staged ? staged : { input: { ...rest, run_file: staged.value.stagedFileId, run_file_name: path } }
}

/** The listing of every place, with the server’s folders where the project has some. The listing never fails for them. */
export async function withServerMounts(of: OfServer, result: OperationResult): Promise<OperationResult> {
  if (!result.ok || !isRecord(result.body) || typeof result.body.result !== 'string') return result
  const listed = await inProject(of, linkedFolders).catch((error: unknown) => {
    console.warn('[mcp] the folders on the office’s server were not listed', error)
    return null
  })
  if (!listed || 'refused' in listed || listed.value.length === 0) return result
  return { ...result, body: { ...result.body, result: `${result.body.result}\n\n${printServerMounts(listed.value)}` } }
}

const rowsOf = (rows: unknown): Given[] => (Array.isArray(rows) ? rows.filter(isRecord) : [])

const sumOf = (rows: readonly Given[]): number => rows.reduce((sum, { count }) => sum + (typeof count === 'number' ? count : 1), 0)

function countsOf(how: unknown, body: Given): Record<string, number> {
  const files = rowsOf(body.files)
  const total = typeof body.total === 'number' ? body.total : files.length
  if (how === 'grep') {
    const counts: Record<string, number> = { documents: total }
    if (files.length === total) counts.hits = sumOf(files)
    if (typeof body.searched === 'number') counts.searched = body.searched
    return counts
  }
  if (Array.isArray(body.folders)) return { folders: body.folders.length }
  if (!Array.isArray(body.entries)) return { files: total }
  const entries = rowsOf(body.entries)
  const folders = entries.filter(({ kind }) => kind === 'folder').length
  return typeof body.next_offset === 'number' ? { files: total } : { files: entries.length - folders, folders }
}

function readOf(how: unknown, body: Given) {
  const counts = countsOf(how, body)
  const found = [counts.documents, counts.files, counts.folders].some((count) => (count ?? 0) > 0)
  return { status: found ? 'ok' : 'empty', counts, ...(how === 'grep' && body.complete === false ? { incomplete: true } : {}) }
}

export function fromServerAnswer(body: Given, asked: Asked, codeRun: boolean): CallToolResult {
  const text = printServerAnswer(asked, body, !codeRun)
  return withRecords(said(text, codeRun ? { ...body, result: text } : body), { [EVIDENCE_KEY]: text.slice(0, MAX_EVIDENCE_CHARS), read: readOf(asked.call.input.how, body) })
}
