/**
 * @vitest-environment node
 */
import { webcrypto } from 'node:crypto'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./dispatch', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./dispatch')>()),
  callOperation: vi.fn(),
}))
vi.mock('@/lib/auth/pinned-session', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/auth/pinned-session')>()),
  MEMBERSHIP_RETRY_MS: 1,
  membershipNow: vi.fn(async () => 'member'),
}))
vi.mock('./telemetry', () => ({ recordOperationCalled: vi.fn(), recordOperationMissing: vi.fn() }))

import { FEATURE_FLAGS } from '@/lib/authz/feature-flags'
import type { RunView } from '@/lib/runs/run-ledger-types'
import { TASKS_EXTENSION } from './ask-calls'
import { callOperation, validateOperationInput } from './dispatch'
import { createAgentDoorHandler } from './mcp-server'
import type { AgentPrincipal } from './principal'

const PROJECT = '6f1c2b1e-7a3d-4d0a-9c55-2f8e6d3b1a01'
const TASK = '6f1c2b1e-7a3d-4d0a-9c55-2f8e6d3b1a02'
const RUN = '6f1c2b1e-7a3d-4d0a-9c55-2f8e6d3b1a03'
const TASK_ID = `run-${PROJECT}.${RUN}`
const AT = '2026-12-22T10:00:00.000Z'
const LATER = '2026-12-22T10:00:05.000Z'

const session = {
  userId: 'user_1',
  email: 'a@example.test',
  name: null,
  accessToken: '',
  organizationId: 'org_1',
  organizationMembershipId: 'om_1',
  role: 'admin' as const,
  permissions: [],
  featureFlags: Object.values(FEATURE_FLAGS),
}
const outside: AgentPrincipal = { actor: 'external_agent', credential: 'person', clientId: 'c', scopes: [], session }
const handler = createAgentDoorHandler(() => undefined)
const TASKS = { extensions: { [TASKS_EXTENSION]: {} } }

type Ledger = NonNullable<RunView['ledger']>

const ledger = (status: Ledger['status'], phase: Ledger['phases'][number]['phase'] = 'researching'): Ledger => ({
  runId: RUN,
  status,
  phases: [{ phase, startedAt: AT }],
  steps: [],
  startedAt: AT,
  updatedAt: LATER,
})

const runView = (status: RunView['status'], extra: Partial<RunView> = {}): RunView => ({
  runId: RUN,
  taskId: TASK,
  conversationId: 's_1',
  messageId: 'm_1',
  status,
  ledger: null,
  report: { text: null, truncated: false, filedDocumentId: null },
  createdAt: AT,
  updatedAt: AT,
  ...extra,
})

const answers = new Map<string, { status: number; body: unknown }>()

beforeAll(() => {
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true })
})

beforeEach(() => {
  vi.stubEnv('REQUIRE_AUTH', 'true')
  answers.clear()
  vi.mocked(callOperation).mockImplementation(async (op, input) => {
    validateOperationInput(op, input)
    const { status, body } = answers.get(op.name) ?? { status: 404, body: { error: 'Unknown run' } }
    return { status, ok: status < 400, body }
  })
})
afterEach(() => {
  vi.mocked(callOperation).mockReset()
  vi.unstubAllEnvs()
})

type Message = { result?: Record<string, unknown>; error?: { code: number }; method?: string; params?: Record<string, unknown> }

async function modern(method: string, params: Record<string, unknown>, capabilities: object = TASKS): Promise<Message[]> {
  const name = params.name ?? params.taskId
  const response = await handler.fetch(
    new Request('https://app.example.test/api/mcp', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        'mcp-protocol-version': '2026-07-28',
        'mcp-method': method,
        ...(typeof name === 'string' ? { 'mcp-name': name } : {}),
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
            'io.modelcontextprotocol/clientInfo': { name: 'spec', version: '1' },
          },
        },
      }),
    }),
    { authInfo: { token: '', clientId: 'c', scopes: [], extra: { principal: outside } } },
  )
  const raw = await response.text()
  const data = raw.split('\n').filter((line) => line.startsWith('data:'))
  return data.length ? data.map((line) => JSON.parse(line.slice(5)) as Message) : [JSON.parse(raw) as Message]
}

const lastOf = (messages: Message[]) => messages[messages.length - 1]
const call = async (name: string, input: Record<string, unknown>, capabilities?: object) =>
  lastOf(await modern('tools/call', { name: 'call-operation', arguments: { name, input } }, capabilities))
const get = async (taskId = TASK_ID) => lastOf(await modern('tasks/get', { taskId }))

const startRun = (capabilities?: object) => call('task-change', { act: 'run', id: PROJECT, taskId: TASK }, capabilities)
const delegate = () => call('task-change', { act: 'delegate', id: PROJECT, kind: 'document', goal: 'Aktenvermerk zur Begehung' })
const delegated = (fields: object) => ({
  status: 201,
  body: { taskId: TASK, runId: RUN, kind: 'document', title: 'Dokument', status: 'queued', conversationId: null, dueAt: null, scheduled: false, nextRunAt: null, ...fields },
})

describe('a task run as an MCP task (SEP-2663)', () => {
  it('starts as a task for a client that declares tasks', async () => {
    answers.set('task-run-start', { status: 200, body: { run: { id: RUN, status: 'running' } } })

    expect((await startRun()).result).toMatchObject({ resultType: 'task', taskId: TASK_ID, status: 'working', ttlMs: null })
  })

  it('stays the plain answer for a client that does not', async () => {
    answers.set('task-run-start', { status: 200, body: { run: { id: RUN, status: 'running' } } })

    expect((await startRun({})).result).not.toHaveProperty('taskId')
  })

  it('is not made of a run that never started', async () => {
    answers.set('task-run-start', { status: 200, body: { run: { id: RUN, status: 'skipped', error: 'at capacity' } } })

    expect((await startRun()).result).not.toHaveProperty('taskId')
  })

  it('is what work handed over becomes, with a deadline or without; a schedule stays a plain answer', async () => {
    answers.set('task-delegate', delegated({}))
    expect((await delegate()).result).toMatchObject({ resultType: 'task', taskId: TASK_ID })

    answers.set('task-delegate', delegated({ dueAt: '2999-01-01T08:00:00.000Z' }))
    expect((await delegate()).result).toHaveProperty('resultType', 'task')

    answers.set('task-delegate', delegated({ runId: null, status: 'scheduled', scheduled: true, nextRunAt: LATER }))
    expect((await delegate()).result).not.toHaveProperty('resultType', 'task')
  })

  it('says what a running run is doing, and when a person has to answer it', async () => {
    answers.set('task-run-get', { status: 200, body: runView('running', { ledger: ledger('running') }) })
    expect((await get()).result).toMatchObject({
      status: 'working',
      statusMessage: expect.stringContaining('researching'),
      createdAt: AT,
      lastUpdatedAt: LATER,
      pollIntervalMs: 5_000,
    })

    answers.set('task-run-get', { status: 200, body: runView('running', { ledger: ledger('waiting') }) })
    expect((await get()).result).toMatchObject({ status: 'working', statusMessage: expect.stringContaining('waits for a person') })
  })

  it('carries the report inline once it ended', async () => {
    answers.set('task-run-get', {
      status: 200,
      body: runView('succeeded', { report: { text: 'Die Attika ist zu hoch.', truncated: false, filedDocumentId: null } }),
    })
    const { result } = await get()

    expect(result).toMatchObject({ status: 'completed' })
    expect(result?.result).not.toHaveProperty('isError')
    expect(JSON.stringify(result?.result)).toContain('Die Attika ist zu hoch.')
  })

  it('completes with an error result when the work failed, and is cancelled only when it was', async () => {
    answers.set('task-run-get', { status: 200, body: runView('failed') })
    expect((await get()).result).toMatchObject({ status: 'completed', result: { isError: true } })

    answers.set('task-run-get', { status: 200, body: runView('interrupted', { ledger: ledger('cancelled') }) })
    const { result } = await get()
    expect(result).toMatchObject({ status: 'cancelled' })
    expect(result).not.toHaveProperty('result')
  })

  it('is unknown to whoever may not see the run, and to an id no run has', async () => {
    expect((await get()).error?.code).toBe(-32602)
    expect((await get('run-x.y')).error?.code).toBe(-32602)
  })

  it('cancels through task-run-cancel and acknowledges a run that had already ended', async () => {
    answers.set('task-run-cancel', { status: 200, body: runView('running') })
    expect(lastOf(await modern('tasks/cancel', { taskId: TASK_ID })).error).toBeUndefined()

    answers.set('task-run-cancel', { status: 409, body: { error: 'This run has already ended' } })
    expect(lastOf(await modern('tasks/cancel', { taskId: TASK_ID })).error).toBeUndefined()

    answers.delete('task-run-cancel')
    expect(lastOf(await modern('tasks/cancel', { taskId: TASK_ID })).error?.code).toBe(-32602)
  })

  it('reaches a listening client with its end', async () => {
    answers.set('task-run-get', { status: 200, body: runView('succeeded') })
    const messages = await modern('subscriptions/listen', { notifications: { taskIds: [TASK_ID] } })

    expect(messages.find((message) => message.method === 'notifications/tasks')?.params).toMatchObject({ taskId: TASK_ID, status: 'completed' })
  })
})
