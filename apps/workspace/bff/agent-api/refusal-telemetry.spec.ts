// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const SPANS = vi.hoisted(() => [] as { attributes: Record<string, unknown> }[])
const EVENTS = vi.hoisted(() => [] as { properties: Record<string, unknown> }[])

vi.mock('@/lib/langfuse/config', () => ({ langfuseApiConfig: () => ({}) }))
vi.mock('@/lib/langfuse/export', async (actual) => ({
  ...(await actual<object>()),
  sendSpans: vi.fn(async (_config: unknown, _name: string, spans: typeof SPANS) => void SPANS.push(...spans)),
}))
vi.mock('@/lib/analytics/posthog-server', () => ({ captureServer: vi.fn((event: (typeof EVENTS)[number]) => void EVENTS.push(event)) }))
vi.mock('./conversation-audience', async (actual) => ({ ...(await actual<object>()), conversationAudienceOf: vi.fn(async () => null) }))
vi.mock('./read-gate', async (actual) => ({
  ...(await actual<object>()),
  readGateFor: () => ({ beforeRead: async () => null, afterRead: async () => null, mayHandOnLink: async () => true }),
}))
vi.mock('./dispatch', async (actual) => ({ ...(await actual<typeof import('./dispatch')>()), callOperation: vi.fn() }))
vi.mock('./script-run-skills', async (actual) => ({ ...(await actual<object>()), skillsForRun: vi.fn(async () => ({ skills: [], files: [], leftOut: {} })) }))
vi.mock('./script-run-design', async (actual) => ({ ...(await actual<object>()), designForRun: vi.fn(async () => ({ name: null, revision: null, leftOut: null, files: [] })) }))

import { WebSocketServer } from 'ws'
import { describeOperation, searchOperations } from './discovery'
import { callOperationTool } from './discovery-call'
import { createAgentDoorHandler } from './mcp-server'
import { callOperation, validateOperationInput } from './dispatch'
import type { AgentPrincipal } from './principal'
import { runScript } from './script-run'
import type { McpCallContext } from './telemetry'

const session = {
  userId: 'user_1',
  email: 'a@example.test',
  name: null,
  accessToken: '',
  organizationId: 'org_1',
  organizationMembershipId: 'om_1',
  role: 'admin' as const,
  permissions: [],
  featureFlags: null,
}
const person: AgentPrincipal = { actor: 'external_agent', credential: 'person', session, clientId: 'c', scopes: [] }
const ctx: McpCallContext = { principal: person }

const WORDS = 'Stiegenhaus-Geheimnis'

const EVERY_ATTRIBUTE = ['client_id', 'decision', 'domain', 'door', 'duration_ms', 'operation', 'outcome', 'problem_code', 'reason', 'status', 'value']
const OF_THE_DOOR = ['protocol_era', 'client_tasks', 'client_apps', 'via', 'trace_linked']
const ALLOWED = new Set([...EVERY_ATTRIBUTE, ...OF_THE_DOOR, 'variant', 'fields'])

interface Recorded {
  readonly operation: string
  readonly reason: string
  readonly variant?: string
  readonly fields?: string
}

async function recorded(call: () => unknown): Promise<Recorded> {
  SPANS.length = 0
  EVENTS.length = 0
  await call()
  await vi.waitFor(() => expect(SPANS.length).toBeGreaterThan(0))
  const span = SPANS[SPANS.length - 1]!
  const metadata = Object.fromEntries(
    Object.entries(span.attributes).flatMap(([key, value]) => (key.startsWith('langfuse.observation.metadata.') ? [[key.slice(30), value]] : [])),
  )
  expect(Object.keys(metadata).filter((key) => !ALLOWED.has(key))).toEqual([])
  expect(Object.keys(metadata)).toEqual(expect.arrayContaining(EVERY_ATTRIBUTE))
  expect(JSON.stringify([SPANS, EVENTS])).not.toContain(WORDS)
  const { operation, reason, variant, fields } = metadata as Record<string, string>
  return { operation: operation!, reason: reason!, ...(variant ? { variant } : {}), ...(fields ? { fields } : {}) }
}

const handler = createAgentDoorHandler(() => undefined)

/** A `tools/call` as a client sends it, so arguments the SDK turns away are turned away by the SDK. */
async function overTheDoor(name: string, args: unknown): Promise<string> {
  const response = await handler.fetch(
    new Request('https://app.example.test/api/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json', 'mcp-protocol-version': '2025-11-25' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
    }),
    { authInfo: { token: '', clientId: 'c', scopes: [], extra: { principal: person } } },
  )
  return response.text()
}

const call = (name: string, input: unknown) => () => callOperationTool(ctx, { name, input })

describe('what a refused call records', () => {
  beforeEach(() => {
    vi.mocked(callOperation).mockImplementation(async (op, input) => {
      validateOperationInput(op, input)
      return { status: 404, ok: false, body: { error: `no ${WORDS}`, code: 'NOT_FOUND' } }
    })
  })

  const CASES: readonly [string, () => unknown, Recorded][] = [
    ['an unknown operation', call(`${WORDS}-list`, {}), { operation: 'unknown', reason: 'unknown_operation' }],
    ['a field of an unknown name', call('task-get', { view: 'list', projectId: '00000000-0000-4000-8000-000000000000', [WORDS]: WORDS }), { operation: 'task-get', variant: 'list', reason: 'unknown_field', fields: '?' }],
    ['a field another operation has', call('task-get', { view: 'list', projectId: '00000000-0000-4000-8000-000000000000', shelf: WORDS }), { operation: 'task-get', variant: 'list', reason: 'unknown_field', fields: 'shelf' }],
    ['a wrong value', call('task-get', { view: 'list', projectId: WORDS }), { operation: 'task-get', variant: 'list', reason: 'wrong_value', fields: 'projectId' }],
    ['a missing id', call('task-get', { view: 'list' }), { operation: 'task-get', variant: 'list', reason: 'missing_field', fields: 'projectId' }],
    ['a missing variant', call('task-change', { note: WORDS }), { operation: 'task-change', reason: 'missing_field', fields: 'act' }],
    ['an unknown variant', call('task-get', { view: WORDS }), { operation: 'task-get', reason: 'unknown_variant', fields: 'view' }],
    ['an input that is no object', call('task-get', WORDS), { operation: 'task-get', reason: 'input_not_object', fields: 'input' }],
    ['a call with no name', () => callOperationTool(ctx, { input: { a: WORDS } }), { operation: 'unknown', reason: 'bad_call', fields: 'name' }],
    ['a page that is none', call('task-get', { view: 'list', answerPage: WORDS }), { operation: 'unknown', reason: 'bad_page', fields: 'answerPage' }],
    ['a route’s own refusal', call('task-get', { view: 'one', projectId: '00000000-0000-4000-8000-000000000000', taskId: WORDS }), { operation: 'task-get', variant: 'one', reason: 'not_found' }],
    ['a backend operation’s input', call('law-lookup', { [WORDS]: WORDS }), { operation: 'law-lookup', reason: 'unknown_field', fields: '?' }],
    ['a write that only pages', call('task-change', { act: 'run', projectId: '00000000-0000-4000-8000-000000000000', taskId: 't', answerPage: 2 }), { operation: 'task-change', variant: 'run', reason: 'paged_write', fields: 'answerPage' }],
    ['an operation only a script may run', call('document-list', { view: 'deletions' }), { operation: 'document-list', variant: 'deletions', reason: 'code_mode_only' }],
    ['a search that is no search', () => searchOperations(ctx, { query: 4, [WORDS]: 1 }), { operation: 'search-operations', reason: 'wrong_value', fields: 'query' }],
    ['a variant nobody has, described', () => describeOperation(ctx, { name: 'task-get', variant: WORDS }), { operation: 'describe-operation', reason: 'unknown_variant', fields: 'variant' }],
  ]

  it.each(CASES)('%s', async (_name, run, expected) => {
    expect(await recorded(run)).toEqual(expected)
  })
})

describe('what arguments the SDK refuses record', () => {
  beforeEach(() => vi.stubEnv('CODE_RUNNER_URL', 'http://runner.test'))
  afterEach(() => vi.unstubAllEnvs())

  it.each([
    ['call-operation', { input: {} }, { operation: 'unknown', reason: 'bad_call', fields: 'name' }],
    ['call-operation', { name: 'task-get', input: WORDS }, { operation: 'task-get', reason: 'input_not_object', fields: 'input' }],
    ['call-operation', { name: 'task-get', [WORDS]: WORDS }, { operation: 'task-get', reason: 'unknown_field', fields: '?' }],
    ['call-operation', { name: WORDS, [WORDS]: 1 }, { operation: 'unknown', reason: 'unknown_field', fields: '?' }],
    ['search-operations', { query: 4 }, { operation: 'search-operations', reason: 'wrong_value', fields: 'query' }],
    ['describe-operation', {}, { operation: 'describe-operation', reason: 'missing_field', fields: 'name' }],
    ['describe-operation', { name: 'task-get', field: 7 }, { operation: 'describe-operation', reason: 'wrong_value', fields: 'field' }],
    ['report-missing-operation', { [WORDS]: WORDS }, { operation: 'report-missing-operation', reason: 'unknown_field', fields: '?,description' }],
    ['script-run', {}, { operation: 'script-run', reason: 'missing_field', fields: 'source' }],
    ['script-run', { source: 'x', timeoutSeconds: WORDS }, { operation: 'script-run', reason: 'wrong_value', fields: 'timeoutSeconds' }],
  ])('%s %j', async (tool, args, expected) => {
    expect(await recorded(async () => expect(await overTheDoor(tool, args)).toContain('"isError":true'))).toEqual(expected)
    expect(SPANS).toHaveLength(1)
  })

  it('records an operation nobody has, described, under its own reason', async () => {
    expect(await recorded(() => overTheDoor('describe-operation', { name: WORDS }))).toEqual({ operation: 'describe-operation', reason: 'unknown_operation' })
  })
})

describe('what a script that ends badly records', () => {
  let server: WebSocketServer
  let reply: (socket: import('ws').WebSocket) => void

  beforeEach(async () => {
    server = new WebSocketServer({ port: 0 })
    await new Promise((done) => server.once('listening', done))
    server.on('connection', (socket) => socket.once('message', () => reply(socket)))
    vi.stubEnv('CODE_RUNNER_URL', `http://127.0.0.1:${(server.address() as { port: number }).port}`)
  })
  afterEach(async () => {
    vi.unstubAllEnvs()
    await new Promise((done) => server.close(done))
  })

  const result = (body: Record<string, unknown>, status = 200) => (socket: import('ws').WebSocket) => socket.send(JSON.stringify({ type: 'result', status, body }))
  const script = () => runScript(ctx, { source: `export default async () => "${WORDS}"` })

  it.each([
    ['the agent’s own code throws', result({ status: 'error', stderr: `TypeError: ${WORDS} is not a function` }), 'script_error'],
    ['the source does not compile', result({ status: 'error', stderr: `TypeScript: unexpected ${WORDS}` }), 'script_syntax'],
    ['the run takes too long', result({ status: 'timeout', stderr: 'execution timed out' }), 'script_timeout'],
    ['the script calls too often', result({ status: 'error', stderr: 'Error: A run may call tools at most 50 times.' }), 'script_call_limit'],
    ['the runner is broken', result({}, 500), 'runner_failed'],
    ['the runner fails during a run', result({ status: 'error', stderr: WORDS, fault: 'runner' }), 'runner_failed'],
  ])('%s', async (_name, answer, reason) => {
    reply = answer
    expect(await recorded(script)).toEqual({ operation: 'script-run', reason })
    expect(SPANS.at(-1)!.attributes['langfuse.observation.level']).toBe(reason === 'runner_failed' ? 'ERROR' : 'WARNING')
  })

  it('a third run while two are running', async () => {
    const waiting: import('ws').WebSocket[] = []
    reply = (socket) => waiting.push(socket)
    const running = [script(), script()]
    await vi.waitFor(() => expect(waiting).toHaveLength(2))
    expect(await recorded(script)).toEqual({ operation: 'script-run', reason: 'script_runs_limit' })
    waiting.forEach(result({ status: 'ok' }))
    await Promise.all(running)
  })

  it('a destructive call inside a script', async () => {
    reply = (socket) => {
      socket.on('message', () => result({ status: 'error', stderr: 'Error: refused' })(socket))
      socket.send(JSON.stringify({ type: 'tool_call', id: 1, name: 'task_change', args: { act: 'delete', note: WORDS } }))
    }
    SPANS.length = 0
    await runScript(ctx, { source: 'export default async () => tools.task_change({})' })
    await vi.waitFor(() => expect(SPANS).toHaveLength(2))
    expect(SPANS.map((span) => span.attributes['langfuse.observation.metadata.reason'])).toEqual(['needs_person', 'script_call_refused'])
  })
})
