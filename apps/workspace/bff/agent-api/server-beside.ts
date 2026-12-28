import 'server-only'

import type { CallToolResult } from '@modelcontextprotocol/server'
import { isFileServerEnabled } from '@/lib/authz/feature-flags'
import { withTenant } from '@/lib/db/tenant-context'
import { listChatProjectsAmong } from '@/lib/projects/service'
import { linkedFolders } from '@/lib/file-server/service'
import type { LinkedFolder } from '@/lib/file-server/wire'
import { isUuid } from '@/lib/ids'
import { isRecord } from './json-record'
import type { AgentPrincipal } from './principal'
import { printServerMounts } from './print'
import { backendReadShape, readGateFor } from './read-gate'
import { SHELF_WORD } from './shelf-word'

type Given = Readonly<Record<string, unknown>>

export const ON_SERVER_KEY = 'on_server'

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

/** The folders of the office’s server linked to the project a question was about. Asked beside the question itself and never fails it. */
export async function askedBeside(principal: AgentPrincipal, name: string, input: Given): Promise<LinkedFolder[]> {
  const { session } = principal
  try {
    if (!Object.hasOwn(ASKS_FOR_DOCUMENTS, name) || !isFileServerEnabled(session) || !ASKS_FOR_DOCUMENTS[name](input)) return []
    const projectId = projectNamed(name, input) ?? (principal.credential === 'turn' ? (principal.projectId ?? null) : null)
    if (projectId === null || !isUuid(projectId) || !(await mayReach(principal, projectId))) return []
    return await withTenant({ organizationId: session.organizationId, userId: session.userId }, async () =>
      (await listChatProjectsAmong(session, [projectId])).length === 0 ? [] : linkedFolders(session, projectId)
    )
  } catch (error) {
    console.warn('[mcp] the office’s server was not named beside', name, error)
    return []
  }
}

export async function withServerBeside(answer: CallToolResult, asking: Promise<LinkedFolder[]>): Promise<CallToolResult> {
  const folders = await asking
  if (folders.length === 0 || answer.isError) return answer
  const text = printServerMounts(folders)
  const [first, ...rest] = answer.content
  const content = first?.type === 'text' ? [{ ...first, text: `${first.text}\n\n${text}` }, ...rest] : [...answer.content, { type: 'text' as const, text }]
  const { structuredContent } = answer
  return { ...answer, content, ...(isRecord(structuredContent) ? { structuredContent: { ...structuredContent, [ON_SERVER_KEY]: folders } } : {}) }
}
