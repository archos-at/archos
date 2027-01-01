import 'server-only'

import type { CallToolResult } from '@modelcontextprotocol/server'
import { isFileServerEnabled } from '@/lib/authz/feature-flags'
import { withTenant } from '@/lib/db/tenant-context'
import { listChatProjectsAmong } from '@/lib/projects/service'
import { linkedFolders } from '@/lib/file-server/service'
import { SERVER_MOUNT, type LinkedFolder } from '@/lib/file-server/wire'
import { isUuid } from '@/lib/ids'
import { findBackendOperation } from './backend-operations'
import { callText } from './call-text'
import type { OperationResult } from './dispatch'
import { isRecord } from './json-record'
import type { AgentPrincipal } from './principal'
import { printServerAnswer, printServerMounts } from './print'
import { backendReadShape, readGateFor } from './read-gate'
import { ON_SERVER_KEY, askServer } from './server-files'
import { serverRecipe } from './server-recipe'
import { SHELF_WORD } from './shelf-word'
import type { McpCallContext } from './telemetry'

type Given = Readonly<Record<string, unknown>>

const words = (value: unknown): string | null => (typeof value === 'string' && value.trim() !== '' ? value.trim() : null)

const everywhere = (path: unknown): boolean => path === undefined || path === null || (typeof path === 'string' && ['', '/', '/project', '/project/'].includes(path.trim()))

/** The questions about a project’s documents after which an agent would stop, not knowing that more lies on the office’s server. */
const ASKS_FOR_DOCUMENTS: Readonly<Record<string, (input: Given) => boolean>> = {
  'workspace-search': ({ kinds, cursor }) => cursor === undefined && (!Array.isArray(kinds) || kinds.includes('document')),
  'knowledge-search': () => true,
  'files-browse': ({ how, path, paths }) => everywhere(path) && !Array.isArray(paths) && !(how === 'list' && path === '/'),
  'document-list': ({ view, cursor }) => cursor === undefined && (view === undefined || view === 'documents' || view === 'summary' || view === 'sheets'),
  'project-get': () => true,
}

function projectNamed(name: string, input: Given): string | null {
  if (name === 'project-get') return words(input.id)
  const shelf = words(input[SHELF_WORD])
  return words(input.projectId) ?? words(input.project_id) ?? (shelf === 'project' ? null : shelf)
}

/** A turn of the office’s agent reaches the server through its own project only, as every read of the server does. */
async function mayReach(principal: AgentPrincipal, projectId: string): Promise<boolean> {
  if (principal.credential !== 'turn') return true
  if (projectId !== principal.projectId) return false
  return !(await readGateFor(principal).beforeRead(backendReadShape({ name: 'files-browse', domain: 'documents' }), { body: { projectId } }))
}

interface Beside {
  readonly projectId: string
  readonly folders: readonly LinkedFolder[]
  readonly answered?: { readonly input: Given; readonly result: OperationResult; readonly late: boolean }
}

const NOTHING: Beside = { projectId: '', folders: [] }

const asksAlsoThere = (name: string, { how, stemmed }: Given): boolean => name === 'files-browse' && (how === 'grep' || how === 'glob') && stemmed !== true

const LONGEST_WAIT_MS = 3_000

/** What the office’s server has for the question about a project’s documents. Asked beside the question itself, it neither fails it nor holds it up for longer than this. */
export async function askedBeside({ principal, signal }: Pick<McpCallContext, 'principal' | 'signal'>, name: string, input: Given): Promise<Beside> {
  const { session } = principal
  try {
    if (!Object.hasOwn(ASKS_FOR_DOCUMENTS, name) || !isFileServerEnabled(session) || !ASKS_FOR_DOCUMENTS[name](input)) return NOTHING
    const projectId = projectNamed(name, input) ?? (principal.credential === 'turn' ? (principal.projectId ?? null) : null)
    if (projectId === null || !isUuid(projectId) || !(await mayReach(principal, projectId))) return NOTHING
    const folders = await withTenant({ organizationId: session.organizationId, userId: session.userId }, async () =>
      (await listChatProjectsAmong(session, [projectId])).length === 0 ? [] : linkedFolders(session, projectId)
    )
    const op = asksAlsoThere(name, input) && folders.length > 0 ? findBackendOperation(name) : undefined
    if (!op) return { projectId, folders }
    const there = { ...input, projectId, path: SERVER_MOUNT }
    const late = AbortSignal.timeout(LONGEST_WAIT_MS)
    const result = await askServer({ op, principal, named: projectId, signal: signal ? AbortSignal.any([signal, late]) : late, withinMs: LONGEST_WAIT_MS }, there)
    return result.status === 400 ? { projectId, folders } : { projectId, folders, answered: { input: there, result, late: late.aborted } }
  } catch (error) {
    console.warn('[mcp] the office’s server was not asked beside', name, error)
    return NOTHING
  }
}

const reasonIn = (body: unknown): string => (isRecord(body) && typeof body.error === 'string' ? body.error : 'It did not answer.')

const hasMore = (body: Given): boolean => body.mode === 'exact' || (isRecord(body.not_read_yet) && body.not_read_yet.count !== 0)

const toTheEnd = (input: Given): string => `To search it to the end, which can take a minute: ${callText({ name: 'files-browse', input })}`

function besideText({ projectId, folders, answered }: Beside, principal: AgentPrincipal, codeRun: boolean): string {
  if (!answered) return `Not searched here, and most of a project lies there. ${printServerMounts(folders)}\n${serverRecipe(principal, projectId)}`
  const { input, result, late } = answered
  if (!result.ok || !isRecord(result.body)) return late ? `The office’s own server was not searched in time. ${toTheEnd(input)}` : `The office’s own server was not searched. ${reasonIn(result.body)}`
  const said = `On the office’s own server, the same question:\n${printServerAnswer({ call: { name: 'files-browse', input } }, result.body, !codeRun)}`
  return late || hasMore(result.body) ? `${said}\n\n${toTheEnd(input)}` : said
}

const recordsBeside = ({ folders, answered }: Beside, text: string): unknown =>
  answered?.result.ok ? answered.result.body : { folders: folders.map(({ path, connected, awaySince }) => ({ path, reachable: connected, ...(connected ? {} : { awaySince }) })), next: text }

export async function withServerBeside(answer: CallToolResult, asking: Promise<Beside>, { principal, codeRun }: Pick<McpCallContext, 'principal' | 'codeRun'>): Promise<CallToolResult> {
  if (answer.isError) return answer
  const beside = await asking
  if (beside.folders.length === 0) return answer
  const text = besideText(beside, principal, codeRun === true)
  const together = (own: string) => `${beside.answered ? 'In the workspace itself:\n' : ''}${own}\n\n${text}`
  const [first, ...rest] = answer.content
  const content = first?.type === 'text' ? [{ ...first, text: together(first.text) }, ...rest] : [...answer.content, { type: 'text' as const, text }]
  const { structuredContent } = answer
  if (!isRecord(structuredContent)) return { ...answer, content }
  const { result } = structuredContent
  return {
    ...answer,
    content,
    structuredContent: { ...structuredContent, ...(beside.answered && typeof result === 'string' ? { result: together(result) } : {}), [ON_SERVER_KEY]: recordsBeside(beside, text) },
  }
}
