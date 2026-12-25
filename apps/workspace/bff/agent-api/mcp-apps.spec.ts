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
      /mcp-app-views\/[a-z-]+\.html$/.test(String(path)) ? VIEW_HTML : (actual.readFile as (...args: unknown[]) => unknown)(path, ...rest),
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
import { APP_TOOLS, APP_VIEWS, FILE_DROP_URI, operationInputOf, PROPOSAL_CARD_URI, QUESTION_CARD_URI, type AppTool, type AppView } from './catalog/app-views'
import { findOperation } from './catalog'
import { callOperation } from './dispatch'
import { isAppToolFor } from './exposure'
import { createAgentDoorHandler } from './mcp-server'
import { VIEW_UI_META, declaresMcpApps, runAppTool, uiMetaOf } from './mcp-apps'
import { type AgentOperation, annotationsOf } from './operation'
import type { AgentPrincipal } from './principal'
import { readGateFor } from './read-gate'
import { recordOperationCalled } from './telemetry'
import { FEATURE_FLAGS } from '@/lib/authz/feature-flags'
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
  featureFlags: Object.values(FEATURE_FLAGS),
}
const outside: AgentPrincipal = { actor: 'external_agent', credential: 'person', clientId: 'client_claude', scopes: [], session }
const inProduct: AgentPrincipal = { actor: 'piloti', credential: 'turn', clientId: null, scopes: [], session }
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
  vi.stubEnv('REQUIRE_AUTH', 'true')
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
    { authInfo: { token: '', clientId: principal.clientId ?? '', scopes: [], extra: { principal } } },
  )
  const raw = await response.text()
  const data = raw.split('\n').find((line) => line.startsWith('data:'))
  return JSON.parse(data ? data.slice(5) : raw) as { result?: Record<string, unknown>; error?: { message: string } }
}

const tools = async (principal: AgentPrincipal) => ((await rpc(principal, 'tools/list')).result?.tools ?? []) as Listed[]
const modelTools = (listed: Listed[]) => listed.filter((tool) => !isToolVisibilityAppOnly(tool))
type CallResult = {
  isError?: boolean
  structuredContent?: Record<string, unknown>
  content: { type: string; text?: string }[]
  resultType?: string
}
const callTool = async (
  principal: AgentPrincipal,
  name: string,
  args: object,
  capabilities: Record<string, unknown> = RENDERS_APPS,
) => (await rpc(principal, 'tools/call', { name, arguments: args }, capabilities)).result as CallResult

async function legacyRpc(method: string, params: object = {}) {
  const response = await handler.fetch(
    new Request('https://app.example.test/api/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json', 'mcp-protocol-version': '2025-11-25' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    }),
    { authInfo: { token: '', clientId: 'client_claude', scopes: [], extra: { principal: outside } } },
  )
  return JSON.parse(await response.text()) as { result?: Record<string, unknown> }
}

describe('the proposal card resource', () => {
  it('is read as the built document, with the mime type and an empty CSP on the content', async () => {
    const read = (await rpc(outside, 'resources/read', { uri: PROPOSAL_CARD_URI })).result as {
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
      JSON.stringify((await rpc(who, 'resources/read', { uri: PROPOSAL_CARD_URI })).result)
    expect(await read(other)).toBe(await read(outside))
  })

  it('is not offered on the in-product agent’s own door or the platform door', async () => {
    for (const who of [inProduct, platform]) {
      const listed = ((await rpc(who, 'resources/list')).result?.resources ?? []) as { uri: string }[]
      expect(listed.map((resource) => resource.uri)).not.toContain(PROPOSAL_CARD_URI)
      const names = (await tools(who)).map((tool) => tool.name)
      for (const tool of APP_TOOLS) expect(names, who.actor).not.toContain(tool.name)
    }
  })
})

describe('every view', () => {
  it('loads and reaches nothing, but for the file drop, which reaches this app alone', () => {
    for (const view of APP_VIEWS as readonly AppView[]) {
      const { csp } = uiMetaOf(view, 'https://app.example.test')
      expect(csp, view.name).toEqual({ ...VIEW_UI_META.csp, connectDomains: view.uri === FILE_DROP_URI ? ['https://app.example.test'] : [] })
    }
  })

  it('is linked from the operations it draws, each its own tool for a host that renders it', async () => {
    const listed = await tools(outside)
    for (const view of APP_VIEWS) {
      for (const name of view.drawsResultOf) {
        const tool = listed.find((one) => one.name === name)
        expect(tool && getToolUiResourceUri(tool), name).toBe(view.uri)
        expect(tool?.description, name).toContain(view.toolNote)
      }
    }
  })
})

describe('the tool a view draws', () => {
  const ID = '5f0c8a3e-2b7d-4e1a-9c6f-1d2e3f4a5b6c'
  const params = { id: ID }
  const asks = {
    'proposal-get': { params },
    'proposal-list': { query: { projectId: ID } },
    'document-revision-compare': { params, body: { older: ID, page: 1 } },
    'agent-ask-get': { params },
    'passage-check': { body: { quotes: [{ documentId: ID, page: 1, quote: 'mindestens 1,20 m' }] } },
    'project-annotation-list': { query: { projectId: ID } },
    'project-folder-list': { params },
    'bim-model-query': { params: { modelId: ID }, body: { op: 'schedule' } },
    'document-measure': { params, body: { page: 1, operation: 'rooms_detected' } },
  } satisfies Record<Exclude<(typeof APP_VIEWS)[number]['drawsResultOf'][number], 'dxf-measure'>, object>

  it.each(Object.entries(asks))('%s runs its own route under the name the host calls', async (name, input) => {
    vi.mocked(callOperation).mockClear()
    vi.mocked(callOperation).mockResolvedValue({ status: 200, ok: true, body: {} })
    const answer = await callTool(outside, name, input as Record<string, unknown>)
    expect(vi.mocked(callOperation).mock.calls.map(([op]) => op.name), JSON.stringify(answer.content)).toEqual([name])
  })
})

describe('a view of something the office has not switched on', () => {
  it('offers neither the tool nor the buttons that need it', async () => {
    const names = (await tools({ ...outside, session: { ...session, featureFlags: [] } })).map((tool) => tool.name)
    for (const name of ['document-measure', 'plan-measure-keep-rooms']) expect(names, name).not.toContain(name)
    expect(names).toContain('document-revision-compare')
  })
})

describe('what a button sends', () => {
  const DOC = '5f0c8a3e-2b7d-4e1a-9c6f-1d2e3f4a5b6c'
  const inputOf = (name: string, args: Record<string, unknown>) => operationInputOf(APP_TOOLS.find((tool) => tool.name === name) as AppTool, args)

  it('lands where the operation reads it', () => {
    expect(inputOf('plan-compare-page', { id: DOC, page: 3, longSide: 4000 })).toEqual({ params: { id: DOC, page: '3' }, query: { longSide: 4000 } })
    expect(inputOf('open-points-update', { documentId: DOC, id: 'a-1', status: 'resolved', expectedStatus: 'open', note: 'Done.' })).toEqual({
      params: { id: DOC, annotationId: 'a-1' },
      body: { status: 'resolved', expectedStatus: 'open', note: 'Done.' },
    })
    expect(inputOf('file-drop-file', { projectId: 'p-1', stagedFileId: 's-1', name: 'EG.pdf' })).toEqual({
      body: { fields: { projectId: 'p-1', stagedFileId: 's-1', name: 'EG.pdf' } },
    })
    expect(inputOf('proposal-card-apply', { id: DOC })).toEqual({ params: { id: DOC }, body: {} })
  })

  it('is taken by the operation: every button reaches the dispatcher', async () => {
    const PROJECT = '3d1c2f7a-5b8e-4c1d-9f20-6a7b8c9d0e1f'
    const presses = {
      'proposal-card-apply': { id: DOC },
      'proposal-card-dismiss': { id: DOC },
      'plan-compare-page': { id: DOC, page: 1 },
      'answer-evidence-page': { id: DOC, page: 1 },
      'answer-evidence-place': { quotes: [{ documentId: DOC, page: 1, quote: 'mindestens 1,20 m' }] },
      'plan-compare-point': { documentId: DOC, page: 1, shape: 'region', x: 0.1, y: 0.1, w: 0.2, h: 0.2, body: 'Neue Wand', proposed: false },
      'plan-measure-page': { id: DOC, page: 1 },
      'plan-measure-keep': { documentId: DOC, page: 1, shape: 'line', x: 0.1, y: 0.2, points: [[0.1, 0.2], [0.3, 0.2]], body: 'Lichte Breite', kind: 'hint', proposed: false },
      'plan-measure-keep-rooms': { documentId: DOC, page: 1, versionId: PROJECT, rooms: [{ index: 0, at: [0.2, 0.3], body: 'Bad' }] },
      'model-view-shape': { modelId: DOC, part: 1 },
      'model-view-element': { modelId: DOC, op: 'element', globalId: '3vB2YO$MX4xv5uCqZZG05x' },
      'open-points-page': { id: DOC, page: 1 },
      'open-points-update': { documentId: DOC, id: PROJECT, status: 'resolved', expectedStatus: 'open', note: 'Done.' },
      'file-drop-link': { name: 'EG.pdf', size: 12 },
      'file-drop-file': { projectId: PROJECT, stagedFileId: DOC, name: 'EG.pdf', onConflict: 'keep_both' },
    } satisfies Record<(typeof APP_TOOLS)[number]['name'], object>
    for (const tool of APP_TOOLS) {
      vi.mocked(callOperation).mockClear()
      await callTool(outside, tool.name, presses[tool.name])
      expect(vi.mocked(callOperation).mock.calls.map(([op]) => op.name), tool.name).toEqual([tool.operation])
    }
  })

  it('records a press on a write alone: drawing a page decides nothing', async () => {
    await callTool(outside, 'plan-compare-page', { id: DOC, page: 1 })
    expect(vi.mocked(recordOperationCalled).mock.calls[0]?.[0]).not.toHaveProperty('decisionSource')
  })

  it('answers a refusal’s details, so a taken name can be put to the person', async () => {
    const details = { reason: 'name_conflict', name: 'EG.pdf' }
    vi.mocked(callOperation).mockResolvedValueOnce({ status: 409, ok: false, body: { error: 'Taken', code: 'CONFLICT', details } })
    const answer = await callTool(outside, 'file-drop-file', { projectId: DOC, stagedFileId: DOC, name: 'EG.pdf' })
    expect(answer).toMatchObject({ isError: true, structuredContent: { status: 409, details } })
  })
})

describe('the tool that draws it', () => {
  it('is no view for the in-product agent: its proposal-get links to nothing', async () => {
    const get = (await tools(inProduct)).find((tool) => tool.name === 'proposal-get')
    expect(get && getToolUiResourceUri(get)).toBeUndefined()
  })
})

describe('a question to the person', () => {
  const ASK = { questions: [{ question: 'Für wen ist das?', header: 'Brandschutzanforderungen Stiegenhaus', options: [{ label: 'Bauherrin', recommended: true }, { label: 'Gemeinde', recommended: false }] }, { question: 'Was soll hinein?' }] }

  it('is offered as a card to a host that draws MCP Apps, with a way out if it does not', async () => {
    const listed = await tools(outside)
    expect(getToolUiResourceUri(listed.find((tool) => tool.name === 'ask-person') as Listed)).toBe(QUESTION_CARD_URI)
    const answer = await callTool(outside, 'ask-person', ASK)
    expect(answer.isError).toBeFalsy()
    expect(JSON.stringify(answer.content)).toContain('write the questions in your reply')
  })

  it('is not offered to a host that does not say it draws them, where the person would wait before nothing', async () => {
    const listed = ((await rpc(outside, 'tools/list', {}, {})).result?.tools ?? []) as Listed[]
    expect(listed.map((tool) => tool.name)).not.toContain('ask-person')
  })

  it('refuses a question with one option, and says what to do', async () => {
    const answer = await callTool(outside, 'ask-person', { questions: [{ question: 'Rot?', options: [{ label: 'Rot' }] }] })
    expect(answer.isError).toBe(true)
    expect(JSON.stringify(answer.content)).toContain('name another, or give none')
  })

  it('is not offered to the office’s own agent, which has its own, nor on the platform door', async () => {
    for (const who of [inProduct, platform]) expect((await tools(who)).map((tool) => tool.name)).not.toContain('ask-person')
  })
})

describe('the card’s buttons, app-only tools', () => {
  it('are listed for the view, and a host keeps them from the model', async () => {
    const listed = await tools(outside)
    for (const tool of APP_TOOLS) {
      const entry = listed.find((candidate) => candidate.name === tool.name)
      expect(entry, tool.name).toBeDefined()
      expect(isToolVisibilityAppOnly(entry as Listed), tool.name).toBe(true)
      expect(getToolUiResourceUri(entry as Listed), tool.name).toBe(tool.view)
    }
    const shown = modelTools(listed).map((tool) => tool.name)
    for (const tool of APP_TOOLS) expect(shown).not.toContain(tool.name)
    expect(shown).toEqual(['search-operations', 'describe-operation', 'read-operation', 'change-operation', 'delete-operation', 'report-missing-operation', 'ask-person', ...APP_VIEWS.flatMap((view) => view.drawsResultOf)])
  })

  it('are not names the model can find or run through the catalog', async () => {
    const search = await callTool(outside, 'search-operations', { query: 'proposal card apply' })
    expect(JSON.stringify(search)).not.toContain('proposal-card-apply')
    const run = await callTool(outside, 'call-operation', { name: 'proposal-card-apply', input: { params: { id: PROPOSAL_ID } } })
    expect(run.isError).toBe(true)
    expect(callOperation).not.toHaveBeenCalled()
  })

  it('apply runs proposal-apply as the person, through the dispatcher, and answers the decided proposal', async () => {
    vi.mocked(callOperation).mockResolvedValue({ status: 200, ok: true, body: { proposal: proposal('applied') } })
    const result = await callTool(outside, 'proposal-card-apply', { id: PROPOSAL_ID })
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
    const forbidden = await callTool(outside, 'proposal-card-apply', { id: PROPOSAL_ID })
    expect(forbidden).toMatchObject({ isError: true, structuredContent: { status: 403, code: 'FORBIDDEN' } })
    vi.mocked(callOperation).mockResolvedValueOnce({ status: 409, ok: false, body: { error: 'Already decided', code: 'CONFLICT' } })
    const decided = await callTool(outside, 'proposal-card-dismiss', { id: PROPOSAL_ID })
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

  const changes = (tool: AppTool) => !annotationsOf(findOperation(tool.operation) as AgentOperation).readOnlyHint
  const listedUndeclared = async () => ((await rpc(outside, 'tools/list', {}, {})).result?.tools ?? []) as Listed[]

  it('is still offered the views to look at on the 2026-07-28 era, since a host may draw them and not say so', async () => {
    const linked = new Map((await listedUndeclared()).map((tool) => [tool.name, getToolUiResourceUri(tool)]))
    for (const view of APP_VIEWS as readonly AppView[]) {
      for (const name of view.drawsResultOf) expect(linked.get(name), name).toBe(view.needsPresses ? undefined : view.uri)
    }
    const resources = ((await rpc(outside, 'resources/list', {}, {})).result?.resources ?? []) as { uri: string }[]
    for (const view of APP_VIEWS as readonly AppView[]) expect(resources.some(({ uri }) => uri === view.uri), view.name).toBe(!view.needsPresses)
  })

  it('is offered no button that changes something, which its model could press itself', async () => {
    const names = (await listedUndeclared()).map((tool) => tool.name)
    expect(APP_TOOLS.filter(changes).length).toBeGreaterThan(0)
    for (const tool of APP_TOOLS) if (changes(tool)) expect(names).not.toContain(tool.name)
    expect(names).toContain('plan-measure-page')
  })

  it.each(APP_TOOLS.filter(changes).map((tool) => tool.name))('runs no route for %s, called all the same', async (name) => {
    vi.mocked(callOperation).mockClear()
    await callTool(outside, name, { id: PROPOSAL_ID }, {})
    expect(callOperation).not.toHaveBeenCalled()
  })

  it('tells the view that it can only be looked at', async () => {
    vi.mocked(callOperation).mockResolvedValue({ status: 200, ok: true, body: {} })
    const ask = { params: { id: PROPOSAL_ID } }
    const metaOf = async (capabilities?: Record<string, unknown>) => ((await callTool(outside, 'agent-ask-get', ask, capabilities)) as { _meta?: object })._meta ?? {}
    expect(await metaOf({})).toMatchObject({ 'workspace/presses': false })
    expect(await metaOf()).not.toHaveProperty(['workspace/presses'])
  })

  it('cannot run a button there: the tool does not exist for it, and no route runs', async () => {
    const result = await callTool(outside, 'proposal-card-apply', { id: PROPOSAL_ID }, {})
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
    { name: 'proposal-change', input: { act: 'apply', params: { id: PROPOSAL_ID } } },
    { name: 'proposal-change', input: { act: 'dismiss', params: { id: PROPOSAL_ID } } },
    { name: 'proposal-change', input: { act: 'apply', params: { id: PROPOSAL_ID }, body: {} } },
    { name: 'proposal-change', input: { act: 'dismiss', params: { id: PROPOSAL_ID } } },
  ])('is put to the person first (%j), and nothing runs yet', async (args) => {
    vi.stubEnv('INTERNAL_API_TOKEN', 'a-real-internal-token-for-the-mcp-apps-spec')
    const result = await callTool(outside, 'call-operation', args, ELICITS)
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
    const apply = await callTool(outside, 'call-operation', { name: 'proposal-change', input: { act: 'apply', params: { id: PROPOSAL_ID } } }, ELICITS)
    expect(questionOf(apply)).toBe(
      `An agent connected to ${PRODUCT_NAME} wants to apply this ${PRODUCT_NAME} proposal as you: an action, "Delete the document Grundriss EG.pdf" ` +
        '(document-delete), on document "Grundriss EG.pdf". In project "Wohnhaus Lindengasse". Nothing happens unless you confirm.',
    )
    expect(questionOf(apply)).not.toContain(PROPOSAL_ID)
  })

  it('asks in the operation’s own words when the proposal cannot be read as the person, and tells nothing of it', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', 'a-real-internal-token-for-the-mcp-apps-spec')
    vi.mocked(getProposal).mockRejectedValueOnce(new NotFoundError('Proposal not found'))
    const apply = await callTool(outside, 'call-operation', { name: 'proposal-change', input: { act: 'apply', params: { id: PROPOSAL_ID } } }, ELICITS)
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
    const dismiss = await callTool(outside, 'call-operation', { name: 'proposal-change', input: { act: 'dismiss', params: { id: PROPOSAL_ID } } }, ELICITS)
    expect(questionOf(dismiss)).toBe(
      `An agent connected to ${PRODUCT_NAME} wants to discard this ${PRODUCT_NAME} proposal as you: a file move of one file: "Schnitt A-A.pdf". ` +
        'Discarding changes nothing in the workspace. Nothing happens unless you confirm.',
    )
  })

  it('is not asked about on the card: a press is the person’s, and runs', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', 'a-real-internal-token-for-the-mcp-apps-spec')
    vi.mocked(callOperation).mockResolvedValue({ status: 200, ok: true, body: { proposal: proposal('applied') } })
    const result = await callTool(outside, 'proposal-card-apply', { id: PROPOSAL_ID }, ELICITS)
    expect(result.resultType).not.toBe('input_required')
    expect(vi.mocked(callOperation).mock.calls[0]?.[0].name).toBe('proposal-apply')
  })
})

describe('a large proposal', () => {
  const large = () => {
    const big = proposal('proposed')
    return { ...big, payload: { ...big.payload, input: { params: { id: 'p-1' }, body: { name: 'x'.repeat(50_000) } } } }
  }

  it('keeps its structured content for the card; the text the model reads is a page', async () => {
    vi.mocked(callOperation).mockResolvedValue({ status: 200, ok: true, body: { proposal: large() } })
    const read = await callTool(outside, 'proposal-get', { params: { id: PROPOSAL_ID } })
    expect(read.content[0]?.text?.length).toBeLessThanOrEqual(20_000)
    expect(read.content[0]?.text).toMatch(/^More: read-operation \{"name":"proposal-get"/m)
    expect(proposalResponseSchema.safeParse(read.structuredContent).success).toBe(true)

    vi.mocked(callOperation).mockResolvedValue({ status: 200, ok: true, body: { proposal: { ...large(), status: 'applied', canDecide: false } } })
    const applied = await callTool(outside, 'proposal-card-apply', { id: PROPOSAL_ID })
    expect(applied.isError).toBeFalsy()
    expect(proposalResponseSchema.parse(applied.structuredContent).proposal.status).toBe('applied')
  })

  it('is paged as any answer for a caller not offered the views, with no structured content', async () => {
    vi.mocked(callOperation).mockResolvedValue({ status: 200, ok: true, body: { proposal: large() } })
    const read = await callTool(outside, 'call-operation', { name: 'proposal-get', input: { params: { id: PROPOSAL_ID } } }, {})
    expect(read.content[0]?.text).toMatch(/^More: read-operation \{"name":"proposal-get"/m)
    expect(read.structuredContent).toBeUndefined()
  })
})

describe('a refusal before the route answers', () => {
  it('carries the read gate’s status, not one parsed from its words', async () => {
    vi.mocked(readGateFor).mockReturnValueOnce({
      beforeRead: async () => 'This conversation is shared; ask in your own.',
      mayHandOnLink: async () => true,
    } as unknown as ReturnType<typeof readGateFor>)
    const result = await callTool(outside, 'proposal-card-apply', { id: PROPOSAL_ID })
    expect(result).toMatchObject({ isError: true, structuredContent: { status: 403, code: 'FORBIDDEN' } })
    expect(callOperation).not.toHaveBeenCalled()
  })

  it('carries a thrown ApiError’s status and code', async () => {
    vi.mocked(callOperation).mockRejectedValueOnce(new ConflictError('This proposal has already been decided'))
    const result = await callTool(outside, 'proposal-card-dismiss', { id: PROPOSAL_ID })
    expect(result).toMatchObject({ isError: true, structuredContent: { status: 409, code: 'CONFLICT' } })
  })
})

describe('who may press', () => {
  it('is an outside agent only: the in-product agent’s audience has no app-only tool', () => {
    for (const tool of APP_TOOLS) {
      expect(isAppToolFor('person', tool.name)).toBe(true)
      expect(isAppToolFor('turn', tool.name), tool.name).toBe(false)
    }
  })

  it('refuses the in-product agent’s own press of a button, even with a host that declares MCP Apps, and runs no route', async () => {
    for (const tool of APP_TOOLS) {
      const result = await runAppTool({ principal: inProduct, appHost: 'declared' }, tool, { id: PROPOSAL_ID })
      expect(result, tool.name).toMatchObject({ isError: true, structuredContent: { status: 404 } })
    }
    const call = await callTool(inProduct, 'proposal-card-apply', { id: PROPOSAL_ID })
    expect(call?.structuredContent?.proposal).toBeUndefined()
    expect(callOperation).not.toHaveBeenCalled()
  })
})

describe('the extension', () => {
  it('is declared to every outside agent on the 2026-07-28 era, never to the in-product agent', async () => {
    const extensions = async (who: AgentPrincipal) =>
      ((await rpc(who, 'server/discover')).result as { capabilities: { extensions?: Record<string, unknown> } }).capabilities.extensions ?? {}
    expect(await extensions(outside)).toHaveProperty(['io.modelcontextprotocol/ui'])
    expect(await extensions(inProduct)).not.toHaveProperty(['io.modelcontextprotocol/ui'])
    const undeclared = (await rpc(outside, 'server/discover', {}, {})).result as { capabilities: { extensions?: object } }
    expect(undeclared.capabilities.extensions ?? {}).toHaveProperty(['io.modelcontextprotocol/ui'])
  })
})
