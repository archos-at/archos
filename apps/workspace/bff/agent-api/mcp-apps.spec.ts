/**
 * @vitest-environment node
 */

import { webcrypto } from 'node:crypto'
import { getToolUiResourceUri, isToolVisibilityAppOnly } from '@modelcontextprotocol/ext-apps/app-bridge'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const VIEW_HTML = '<!doctype html><html><head></head><body><div id="root"></div><script type="module">/* view */</script></body></html>'

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>()
  return {
    ...actual,
    readFile: vi.fn(async (path: unknown, ...rest: unknown[]) =>
      /mcp-app-views\/(proposal|answer)-card\.html$/.test(String(path)) ? VIEW_HTML : (actual.readFile as (...args: unknown[]) => unknown)(path, ...rest),
    ),
  }
})
vi.mock('./dispatch', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./dispatch')>()),
  callOperation: vi.fn(),
}))
vi.mock('./telemetry', () => ({ recordOperationCalled: vi.fn(), recordOperationMissing: vi.fn() }))
vi.mock('@/lib/proposals/service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/proposals/service')>()),
  getProposal: vi.fn(),
}))
vi.mock('@/lib/db/tenant-context', () => ({ withTenant: vi.fn((_tenant: unknown, run: () => unknown) => run()) }))
vi.mock('./operation-targets-repository', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./operation-targets-repository')>()),
  findProjectName: vi.fn(async () => 'Wohnhaus Lindengasse'),
}))
vi.mock('./read-gate', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./read-gate')>()
  return { ...actual, readGateFor: vi.fn(actual.readGateFor) }
})

import { ConflictError, NotFoundError } from '@/lib/api/errors'
import { getProposal } from '@/lib/proposals/service'
import type { ProposedChangeView } from '@/lib/proposals/types'
import { proposalResponseSchema } from '@/lib/proposals/types'
import { ANSWER_CARD_URI, APP_TOOLS, PROPOSAL_CARD_URI } from './catalog/app-views'
import { MAX_RESULT_CHARS } from './discovery'
import { callOperation } from './dispatch'
import { isAppToolFor } from './exposure'
import { createAgentDoorHandler } from './mcp-server'
import { VIEW_UI_META, declaresMcpApps, runAppTool } from './mcp-apps'
import type { AgentPrincipal } from './principal'
import { readGateFor } from './read-gate'
import { recordOperationCalled } from './telemetry'
import { PRODUCT_NAME } from '@/lib/brand'

const session = {
  userId: 'user_1',
  email: 'a@example.test',
  name: null,
  accessToken: '',
  organizationId: 'org_1',
  organizationMembershipId: 'om_1',
  role: 'member' as const,
  permissions: [],
  featureFlags: null,
}
const outside: AgentPrincipal = { actor: 'external_agent', clientId: 'client_claude', scopes: [], session }
const inProduct: AgentPrincipal = { actor: 'piloti', clientId: null, scopes: [], session }
const platform: AgentPrincipal = { ...outside, door: 'platform' }

const PROPOSAL_ID = '5f0c8a3e-2b7d-4e1a-9c6f-1d2e3f4a5b6c'
const proposal = (status: string) => ({
  id: PROPOSAL_ID,
  kind: 'operation',
  projectId: null,
  status,
  proposedByKind: 'piloti',
  onBehalfOf: 'user_1',
  onBehalfOfName: 'Anna Berger',
  originConversationId: null,
  originMessageId: null,
  createdAt: '2026-10-27T09:12:00.000Z',
  decidedBy: status === 'proposed' ? null : 'user_1',
  decidedByName: status === 'proposed' ? null : 'Anna Berger',
  decidedAt: status === 'proposed' ? null : '2026-10-27T09:20:00.000Z',
  results: null,
  canDecide: status === 'proposed',
  payload: { operation: 'folder-rename', summary: 'Rename the folder', input: { params: { id: 'p-1' } } },
  targets: [],
})

beforeAll(() => {
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true })
})

beforeEach(() => {
  vi.mocked(callOperation).mockReset().mockResolvedValue({ status: 200, ok: true, body: { proposal: proposal('proposed') } })
  vi.mocked(recordOperationCalled).mockReset()
})

afterEach(() => {
  vi.unstubAllEnvs()
})

const RENDERS_APPS = { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } } }
const handler = createAgentDoorHandler(() => undefined)

type Listed = { name: string; description?: string; _meta?: Record<string, unknown> }

async function rpc(
  principal: AgentPrincipal,
  mode: 'search' | 'tools',
  method: string,
  params: object = {},
  capabilities: Record<string, unknown> = RENDERS_APPS,
) {
  const response = await handler.fetch(
    new Request('https://app.example.test/api/mcp', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        'mcp-protocol-version': '2026-07-28',
        'mcp-method': method,
        ...('name' in params || 'uri' in params ? { 'mcp-name': String((params as { name?: string; uri?: string }).name ?? (params as { uri: string }).uri) } : {}),
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method,
        params: {
          ...params,
          _meta: {
            'io.modelcontextprotocol/protocolVersion': '2026-07-28',
            'io.modelcontextprotocol/clientCapabilities': capabilities,
            'io.modelcontextprotocol/clientInfo': { name: 'spec-host', version: '1' },
          },
        },
      }),
    }),
    { authInfo: { token: '', clientId: principal.clientId ?? '', scopes: [], extra: { principal, mode } } },
  )
  const raw = await response.text()
  const data = raw.split('\n').find((line) => line.startsWith('data:'))
  return JSON.parse(data ? data.slice(5) : raw) as { result?: Record<string, unknown>; error?: { message: string } }
}

const tools = async (principal: AgentPrincipal, mode: 'search' | 'tools') =>
  ((await rpc(principal, mode, 'tools/list')).result?.tools ?? []) as Listed[]
const modelTools = (listed: Listed[]) => listed.filter((tool) => !isToolVisibilityAppOnly(tool))
type CallResult = {
  isError?: boolean
  structuredContent?: Record<string, unknown>
  content: { type: string; text?: string }[]
  resultType?: string
}
const callTool = async (
  principal: AgentPrincipal,
  mode: 'search' | 'tools',
  name: string,
  args: object,
  capabilities: Record<string, unknown> = RENDERS_APPS,
) => (await rpc(principal, mode, 'tools/call', { name, arguments: args }, capabilities)).result as CallResult

async function legacyRpc(method: string, params: object = {}) {
  const response = await handler.fetch(
    new Request('https://app.example.test/api/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json', 'mcp-protocol-version': '2025-11-25' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    }),
    { authInfo: { token: '', clientId: 'client_claude', scopes: [], extra: { principal: outside, mode: 'search' } } },
  )
  return JSON.parse(await response.text()) as { result?: Record<string, unknown> }
}

describe('the proposal card resource', () => {
  it('is read as the built document, with the mime type and an empty CSP on the content', async () => {
    const read = (await rpc(outside, 'tools', 'resources/read', { uri: PROPOSAL_CARD_URI })).result as {
      contents: { uri: string; mimeType: string; text: string; _meta: { ui: typeof VIEW_UI_META } }[]
    }
    expect(read.contents).toHaveLength(1)
    const [content] = read.contents
    expect(content).toMatchObject({ uri: PROPOSAL_CARD_URI, mimeType: 'text/html;profile=mcp-app', text: VIEW_HTML })
    expect(content?._meta.ui.csp).toEqual({ connectDomains: [], resourceDomains: [], frameDomains: [], baseUriDomains: [] })
    expect(content?._meta.ui.permissions).toEqual({})
  })

  it('reads the same for every caller: the template carries no tenant data', async () => {
    const other: AgentPrincipal = { ...outside, session: { ...session, userId: 'user_2', organizationId: 'org_2' } }
    const read = async (who: AgentPrincipal) =>
      JSON.stringify((await rpc(who, 'search', 'resources/read', { uri: PROPOSAL_CARD_URI })).result)
    expect(await read(other)).toBe(await read(outside))
  })

  it('is not offered on the in-product agent’s own door or the platform door', async () => {
    for (const who of [inProduct, platform]) {
      const listed = ((await rpc(who, 'search', 'resources/list')).result?.resources ?? []) as { uri: string }[]
      expect(listed.map((resource) => resource.uri)).not.toContain(PROPOSAL_CARD_URI)
      const names = (await tools(who, 'tools')).map((tool) => tool.name)
      for (const tool of APP_TOOLS) expect(names, who.actor).not.toContain(tool.name)
    }
  })
})

describe('the tool that draws it', () => {
  it('is no view for the in-product agent: its proposal-get links to nothing', async () => {
    const get = (await tools(inProduct, 'tools')).find((tool) => tool.name === 'proposal-get')
    expect(get && getToolUiResourceUri(get)).toBeUndefined()
  })
})

describe('the card’s buttons, app-only tools', () => {
  it.each(['search', 'tools'] as const)('are listed in %s mode for the view, and a host keeps them from the model', async (mode) => {
    const listed = await tools(outside, mode)
    for (const tool of APP_TOOLS) {
      const entry = listed.find((candidate) => candidate.name === tool.name)
      expect(entry, tool.name).toBeDefined()
      expect(isToolVisibilityAppOnly(entry as Listed), tool.name).toBe(true)
      expect(getToolUiResourceUri(entry as Listed), tool.name).toBe(PROPOSAL_CARD_URI)
    }
    const shown = modelTools(listed).map((tool) => tool.name)
    for (const tool of APP_TOOLS) expect(shown).not.toContain(tool.name)
    if (mode === 'search') {
      expect(shown).toEqual([
        'search-operations',
        'describe-operation',
        'call-operation',
        'report-missing-operation',
        'proposal-get',
        'agent-ask-create',
        'agent-ask-get',
      ])
    }
  })

  it('are not names the model can find or run through the catalog', async () => {
    const search = await callTool(outside, 'search', 'search-operations', { query: 'proposal card apply' })
    expect(JSON.stringify(search)).not.toContain('proposal-card-apply')
    const run = await callTool(outside, 'search', 'call-operation', { name: 'proposal-card-apply', input: { params: { id: PROPOSAL_ID } } })
    expect(run.isError).toBe(true)
    expect(callOperation).not.toHaveBeenCalled()
  })

  it('apply runs proposal-apply as the person, through the dispatcher, and answers the decided proposal', async () => {
    vi.mocked(callOperation).mockResolvedValue({ status: 200, ok: true, body: { proposal: proposal('applied') } })
    const result = await callTool(outside, 'search', 'proposal-card-apply', { id: PROPOSAL_ID })
    expect(result.isError).toBeFalsy()
    expect(proposalResponseSchema.parse(result.structuredContent).proposal.status).toBe('applied')
    const [op, input, person, reader] = vi.mocked(callOperation).mock.calls[0] ?? []
    expect(op?.name).toBe('proposal-apply')
    expect(op?.path).toBe('/api/proposals/[id]/apply')
    expect(input).toEqual({ params: { id: PROPOSAL_ID }, body: {} })
    expect(person).toBe(session)
    expect(reader).toBe('agent')
    expect(vi.mocked(recordOperationCalled).mock.calls[0]?.[0]).toMatchObject({ decisionSource: 'app' })
  })

  it('answer a refusal of the route with its status: 403 for a person without the right, 409 once decided', async () => {
    vi.mocked(callOperation).mockResolvedValueOnce({ status: 403, ok: false, body: { error: 'Forbidden', code: 'FORBIDDEN' } })
    const forbidden = await callTool(outside, 'search', 'proposal-card-apply', { id: PROPOSAL_ID })
    expect(forbidden).toMatchObject({ isError: true, structuredContent: { status: 403, code: 'FORBIDDEN' } })
    vi.mocked(callOperation).mockResolvedValueOnce({ status: 409, ok: false, body: { error: 'Already decided', code: 'CONFLICT' } })
    const decided = await callTool(outside, 'search', 'proposal-card-dismiss', { id: PROPOSAL_ID })
    expect(decided).toMatchObject({ isError: true, structuredContent: { status: 409, code: 'CONFLICT' } })
  })
})

describe('a client that does not render MCP Apps', () => {
  it('reads which clients declare it: the extension with the MCP Apps mime type, nothing less', () => {
    expect(declaresMcpApps(RENDERS_APPS)).toBe(true)
    expect(declaresMcpApps({})).toBe(false)
    expect(declaresMcpApps({ extensions: { 'io.modelcontextprotocol/ui': {} } })).toBe(false)
    expect(declaresMcpApps({ extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html'] } } })).toBe(false)
  })

  it.each(['search', 'tools'] as const)('is offered neither the view, its link nor its buttons on the 2026-07-28 era (%s)', async (mode) => {
    const listed = ((await rpc(outside, mode, 'tools/list', {}, {})).result?.tools ?? []) as Listed[]
    const names = listed.map((tool) => tool.name)
    for (const tool of APP_TOOLS) expect(names).not.toContain(tool.name)
    for (const tool of listed) expect(getToolUiResourceUri(tool), tool.name).toBeUndefined()
    if (mode === 'search') expect(names).toEqual(['search-operations', 'describe-operation', 'call-operation', 'report-missing-operation'])
    const resources = ((await rpc(outside, mode, 'resources/list', {}, {})).result?.resources ?? []) as { uri: string }[]
    expect(resources.map((resource) => resource.uri)).not.toContain(PROPOSAL_CARD_URI)
  })

  it('cannot run a button there: the tool does not exist for it, and no route runs', async () => {
    const result = await callTool(outside, 'tools', 'proposal-card-apply', { id: PROPOSAL_ID }, {})
    expect(result?.structuredContent?.proposal).toBeUndefined()
    expect(callOperation).not.toHaveBeenCalled()
  })

  it('on the 2025 era, which declares nothing, is offered the card as before, and a press is not recorded as a press', async () => {
    const names = ((await legacyRpc('tools/list')).result?.tools as Listed[]).map((tool) => tool.name)
    for (const tool of APP_TOOLS) expect(names).toContain(tool.name)
    vi.mocked(callOperation).mockResolvedValue({ status: 200, ok: true, body: { proposal: proposal('applied') } })
    await legacyRpc('tools/call', { name: 'proposal-card-apply', arguments: { id: PROPOSAL_ID } })
    expect(vi.mocked(callOperation).mock.calls[0]?.[0].name).toBe('proposal-apply')
    expect(vi.mocked(recordOperationCalled).mock.calls[0]?.[0]).toMatchObject({ decisionSource: 'app-unverified' })
  })
})

describe('a model deciding a proposal itself', () => {
  const ELICITS = { ...RENDERS_APPS, elicitation: { form: {} } }

  it.each([
    ['search', 'call-operation', { name: 'proposal-apply', input: { params: { id: PROPOSAL_ID } } }],
    ['search', 'call-operation', { name: 'proposal-dismiss', input: { params: { id: PROPOSAL_ID } } }],
    ['tools', 'proposal-apply', { params: { id: PROPOSAL_ID }, body: {} }],
    ['tools', 'proposal-dismiss', { params: { id: PROPOSAL_ID } }],
  ] as const)('is put to the person first (%s, %s %j), and nothing runs yet', async (mode, name, args) => {
    vi.stubEnv('INTERNAL_API_TOKEN', 'a-real-internal-token-for-the-mcp-apps-spec')
    const result = await callTool(outside, mode, name, args, ELICITS)
    expect(result.resultType, JSON.stringify(result)).toBe('input_required')
    expect(callOperation).not.toHaveBeenCalled()
  })

  const questionOf = (result: CallResult) =>
    (result as unknown as { inputRequests: { confirm: { params: { message: string } } } }).inputRequests.confirm.params.message

  it('asks in the words of the proposal: what it does, what it names, in which project', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', 'a-real-internal-token-for-the-mcp-apps-spec')
    vi.mocked(getProposal).mockResolvedValueOnce({
      ...proposal('proposed'),
      projectId: '3d1c2f7a-5b8e-4c1d-9f20-6a7b8c9d0e1f',
      payload: { operation: 'document-delete', summary: 'Delete the document Grundriss EG.pdf', input: { params: { id: 'd-1' } } },
      targets: [{ type: 'document', id: 'd-1', name: 'Grundriss EG.pdf' }],
    } as ProposedChangeView)
    const apply = await callTool(outside, 'search', 'call-operation', { name: 'proposal-apply', input: { params: { id: PROPOSAL_ID } } }, ELICITS)
    expect(questionOf(apply)).toBe(
      `An agent connected to ${PRODUCT_NAME} wants to apply this ${PRODUCT_NAME} proposal as you: an action, "Delete the document Grundriss EG.pdf" ` +
        '(document-delete), on document "Grundriss EG.pdf". In project "Wohnhaus Lindengasse". Nothing happens unless you confirm.',
    )
    expect(questionOf(apply)).not.toContain(PROPOSAL_ID)
  })

  it('asks in the operation’s own words when the proposal cannot be read as the person, and tells nothing of it', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', 'a-real-internal-token-for-the-mcp-apps-spec')
    vi.mocked(getProposal).mockRejectedValueOnce(new NotFoundError('Proposal not found'))
    const apply = await callTool(outside, 'search', 'call-operation', { name: 'proposal-apply', input: { params: { id: PROPOSAL_ID } } }, ELICITS)
    const question = questionOf(apply)
    expect(question.startsWith(`An agent connected to ${PRODUCT_NAME} wants to make this change as you: Apply a proposed change`)).toBe(true)
    expect(question).toMatch(/Nothing changes unless you confirm\.$/)
    expect(question).not.toMatch(new RegExp(`this ${PRODUCT_NAME} proposal|Rename the folder|In project|an action`))
    expect(callOperation).not.toHaveBeenCalled()
  })

  it('asks a discard in the words of a file proposal', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', 'a-real-internal-token-for-the-mcp-apps-spec')
    vi.mocked(getProposal).mockResolvedValueOnce({
      ...proposal('proposed'),
      kind: 'file_operation',
      projectId: null,
      payload: { operation: 'move', operations: [{ document: 'Schnitt A-A.pdf', current: 'Nachweise', target_folder: 'Einreichung' }] },
    } as unknown as ProposedChangeView)
    const dismiss = await callTool(outside, 'search', 'call-operation', { name: 'proposal-dismiss', input: { params: { id: PROPOSAL_ID } } }, ELICITS)
    expect(questionOf(dismiss)).toBe(
      `An agent connected to ${PRODUCT_NAME} wants to discard this ${PRODUCT_NAME} proposal as you: a file move of one file: "Schnitt A-A.pdf". ` +
        'Discarding changes nothing in the workspace. Nothing happens unless you confirm.',
    )
  })

  it('is not asked about on the card: a press is the person’s, and runs', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', 'a-real-internal-token-for-the-mcp-apps-spec')
    vi.mocked(callOperation).mockResolvedValue({ status: 200, ok: true, body: { proposal: proposal('applied') } })
    const result = await callTool(outside, 'search', 'proposal-card-apply', { id: PROPOSAL_ID }, ELICITS)
    expect(result.resultType).not.toBe('input_required')
    expect(vi.mocked(callOperation).mock.calls[0]?.[0].name).toBe('proposal-apply')
  })
})

describe('a large proposal', () => {
  const large = () => {
    const big = proposal('proposed')
    return { ...big, payload: { ...big.payload, input: { params: { id: 'p-1' }, body: { name: 'x'.repeat(50_000) } } } }
  }

  it('keeps its structured content for the card; only the text the model reads is capped', async () => {
    vi.mocked(callOperation).mockResolvedValue({ status: 200, ok: true, body: { proposal: large() } })
    const read = await callTool(outside, 'search', 'proposal-get', { params: { id: PROPOSAL_ID } })
    expect(read.content[0]?.text?.length).toBeLessThan(MAX_RESULT_CHARS + 1_000)
    expect(read.content[0]?.text).toContain('[Truncated')
    expect(proposalResponseSchema.safeParse(read.structuredContent).success).toBe(true)

    vi.mocked(callOperation).mockResolvedValue({ status: 200, ok: true, body: { proposal: { ...large(), status: 'applied', canDecide: false } } })
    const applied = await callTool(outside, 'search', 'proposal-card-apply', { id: PROPOSAL_ID })
    expect(applied.isError).toBeFalsy()
    expect(proposalResponseSchema.parse(applied.structuredContent).proposal.status).toBe('applied')
  })

  it('is capped as any answer for a caller not offered the views: no structured content past the cap', async () => {
    vi.mocked(callOperation).mockResolvedValue({ status: 200, ok: true, body: { proposal: large() } })
    const read = await callTool(outside, 'search', 'call-operation', { name: 'proposal-get', input: { params: { id: PROPOSAL_ID } } }, {})
    expect(read.content[0]?.text).toContain('[Truncated')
    expect(read.structuredContent).toBeUndefined()
  })
})

describe('the answer card', () => {
  const ASK_ID = '2b5c8d1e-3f4a-4b6c-8d7e-9f0a1b2c3d4e'
  const longAsk = () => ({
    id: ASK_ID,
    conversationId: 's_11111111_1111_4111_8111_111111111111',
    projectId: null,
    state: 'completed',
    question: 'Welche Feuerwiderstandsklasse?',
    reason: null,
    answer: { messageId: 'm-1', text: 'REI 90 [1]. '.repeat(MAX_RESULT_CHARS / 8), sources: [] },
    documents: [],
    createdAt: '2026-12-09T09:00:00.000Z',
    updatedAt: '2026-12-09T09:00:30.000Z',
    endedAt: '2026-12-09T09:00:30.000Z',
    pollAfterSeconds: null,
  })

  it('is read as the built document, like the proposal card', async () => {
    const read = (await rpc(outside, 'tools', 'resources/read', { uri: ANSWER_CARD_URI })).result as {
      contents: { uri: string; mimeType: string; text: string }[]
    }
    expect(read.contents).toEqual([expect.objectContaining({ uri: ANSWER_CARD_URI, mimeType: 'text/html;profile=mcp-app', text: VIEW_HTML })])
  })

  it.each(['search', 'tools'] as const)('is what agent-ask-create and agent-ask-get draw in %s mode, and their description says so', async (mode) => {
    const listed = await tools(outside, mode)
    for (const name of ['agent-ask-create', 'agent-ask-get']) {
      const entry = listed.find((tool) => tool.name === name)
      expect(entry && getToolUiResourceUri(entry), name).toBe(ANSWER_CARD_URI)
      expect(entry?.description, name).toContain('do not restate it')
    }
  })

  it('keeps a long answer’s structured content for the card, and caps it for a caller not offered the views', async () => {
    vi.mocked(callOperation).mockResolvedValue({ status: 200, ok: true, body: longAsk() })
    const drawn = await callTool(outside, 'search', 'agent-ask-create', { body: { question: 'Welche Feuerwiderstandsklasse?' } })
    expect(drawn.content[0]?.text).toContain('[Truncated')
    expect(drawn.structuredContent).toMatchObject({ id: ASK_ID, state: 'completed' })

    const plain = await callTool(outside, 'tools', 'agent-ask-create', { body: { question: 'Welche Feuerwiderstandsklasse?' } }, {})
    expect(plain.content[0]?.text).toContain('[Truncated')
    expect(plain.structuredContent).toBeUndefined()
    const listed = ((await rpc(outside, 'tools', 'tools/list', {}, {})).result?.tools ?? []) as Listed[]
    expect(listed.find((tool) => tool.name === 'agent-ask-create')?.description).not.toContain('MCP Apps')
  })
})

describe('a refusal before the route answers', () => {
  it('carries the read gate’s status, not one parsed from its words', async () => {
    vi.mocked(readGateFor).mockReturnValueOnce({
      beforeRead: async () => 'This conversation is shared; ask in your own.',
      mayHandOnLink: async () => true,
    } as unknown as ReturnType<typeof readGateFor>)
    const result = await callTool(outside, 'search', 'proposal-card-apply', { id: PROPOSAL_ID })
    expect(result).toMatchObject({ isError: true, structuredContent: { status: 403, code: 'FORBIDDEN' } })
    expect(callOperation).not.toHaveBeenCalled()
  })

  it('carries a thrown ApiError’s status and code', async () => {
    vi.mocked(callOperation).mockRejectedValueOnce(new ConflictError('This proposal has already been decided'))
    const result = await callTool(outside, 'search', 'proposal-card-dismiss', { id: PROPOSAL_ID })
    expect(result).toMatchObject({ isError: true, structuredContent: { status: 409, code: 'CONFLICT' } })
  })
})

describe('who may press', () => {
  it('is an outside agent only: the in-product agent’s audience has no app-only tool', () => {
    for (const tool of APP_TOOLS) {
      expect(isAppToolFor('external', tool.name)).toBe(true)
      expect(isAppToolFor('agent', tool.name), tool.name).toBe(false)
    }
  })

  it('refuses the in-product agent’s own press of a button, even with a host that declares MCP Apps, and runs no route', async () => {
    for (const tool of APP_TOOLS) {
      const result = await runAppTool({ principal: inProduct, mode: 'tools', appHost: 'declared' }, tool, { id: PROPOSAL_ID })
      expect(result, tool.name).toMatchObject({ isError: true, structuredContent: { status: 404 } })
    }
    const call = await callTool(inProduct, 'tools', 'proposal-card-apply', { id: PROPOSAL_ID })
    expect(call?.structuredContent?.proposal).toBeUndefined()
    expect(callOperation).not.toHaveBeenCalled()
  })
})

describe('the extension', () => {
  it('is declared to an outside agent on the 2026-07-28 era, never to the in-product agent', async () => {
    const extensions = async (who: AgentPrincipal) =>
      ((await rpc(who, 'search', 'server/discover')).result as { capabilities: { extensions?: Record<string, unknown> } }).capabilities.extensions ?? {}
    expect(await extensions(outside)).toHaveProperty(['io.modelcontextprotocol/ui'])
    expect(await extensions(inProduct)).not.toHaveProperty(['io.modelcontextprotocol/ui'])
    const undeclared = (await rpc(outside, 'search', 'server/discover', {}, {})).result as { capabilities: { extensions?: object } }
    expect(undeclared.capabilities.extensions ?? {}).not.toHaveProperty(['io.modelcontextprotocol/ui'])
  })
})
