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

import type { AskState, AskView } from '@/lib/agent-asks/ask-wire'
import { membershipNow } from '@/lib/auth/pinned-session'
import { TASKS_EXTENSION, askCreateInputOf } from './ask-calls'
import { AI_GENERATED_META } from './ai-generated-meta'
import { callOperation, validateOperationInput } from './dispatch'
import { MAX_LISTENED_TASKS } from './door/task-listen'
import { createAgentDoorHandler } from './mcp-server'
import type { AgentPrincipal } from './principal'
import { PRODUCT_NAME } from '@/lib/brand'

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
const outside: AgentPrincipal = { actor: 'external_agent', credential: 'person', clientId: 'c', scopes: [], session }
const inProduct: AgentPrincipal = { actor: 'piloti', credential: 'turn', clientId: null, scopes: [], session }

const ASK_ID = '0d7b3a5e-7c1c-4a4e-9a63-6a4a1f5f1c11'

beforeAll(() => {
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true })
})

function view(state: AskState, extra: Partial<AskView> = {}): AskView {
  const terminal = !['submitted', 'working'].includes(state)
  return {
    id: ASK_ID,
    conversationId: 's_1',
    projectId: null,
    state,
    question: 'Wie hoch darf die Attika sein?',
    reason: null,
    answer: state === 'completed' ? { messageId: 'm_1', text: 'Höchstens 1,20 m.' } : null,
    documents: [],
    createdAt: '2026-10-22T10:00:00.000Z',
    updatedAt: '2026-10-22T10:00:05.000Z',
    endedAt: terminal ? '2026-10-22T10:00:05.000Z' : null,
    pollAfterSeconds: terminal ? null : 10,
    ...extra,
  }
}

function askRoutes(gets: AskState[], create: AskState = 'working') {
  const queue = [...gets]
  vi.mocked(callOperation).mockImplementation(async (op, input) => {
    validateOperationInput(op, input)
    if (op.name === 'agent-ask-create') return { status: 202, ok: true, body: view(create) }
    if (op.name === 'agent-ask-get') {
      await new Promise((resolve) => setTimeout(resolve, 5))
      return { status: 200, ok: true, body: view(queue.shift() ?? 'completed') }
    }
    if (op.name === 'agent-ask-cancel') return { status: 200, ok: true, body: view('canceled') }
    return { status: 200, ok: true, body: { projects: [] } }
  })
}

const calls = (name: string) => vi.mocked(callOperation).mock.calls.filter(([op]) => op.name === name)

beforeEach(() => askRoutes(['working', 'completed']))
afterEach(() => vi.mocked(callOperation).mockReset())

const handler = createAgentDoorHandler(() => undefined)

const TASKS = { extensions: { [TASKS_EXTENSION]: {} } }

async function modern(
  method: string,
  params: Record<string, unknown>,
  options: { name?: string; capabilities?: object; meta?: object; principal?: AgentPrincipal } = {},
) {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
    'mcp-protocol-version': '2026-07-28',
    'mcp-method': method,
  }
  if (options.name) headers['mcp-name'] = options.name
  const _meta = {
    'io.modelcontextprotocol/protocolVersion': '2026-07-28',
    'io.modelcontextprotocol/clientCapabilities': options.capabilities ?? {},
    'io.modelcontextprotocol/clientInfo': { name: 'spec', version: '1' },
    ...options.meta,
  }
  const response = await handler.fetch(
    new Request('https://app.example.test/api/mcp', {
      method: 'POST',
      headers,
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: { ...params, _meta } }),
    }),
    { authInfo: { token: '', clientId: 'c', scopes: [], extra: { principal: options.principal ?? outside } } },
  )
  return { status: response.status, type: response.headers.get('content-type') ?? '', messages: messagesOf(await response.text()) }
}

type Message = { method?: string; params?: Record<string, unknown>; result?: Record<string, unknown>; error?: { code: number; message: string } }

function messagesOf(raw: string): Message[] {
  const data = raw.split('\n').filter((line) => line.startsWith('data:'))
  return data.length ? data.map((line) => JSON.parse(line.slice(5)) as Message) : [JSON.parse(raw) as Message]
}

const last = (messages: Message[]) => messages[messages.length - 1]

const askCall = (input: Record<string, unknown> = { body: { question: 'Wie hoch darf die Attika sein?' } }) => ({
  name: 'call-operation',
  arguments: { name: 'agent-ask', input: { act: 'ask', ...input } },
})

interface ToolText {
  content: { text: string }[]
  isError?: boolean
  _meta?: Record<string, unknown>
}

describe('progress while the agent answers', () => {
  it('streams progress against the wait budget, then the answer, when the call carries a progress token', async () => {
    const { type, messages } = await modern('tools/call', askCall(), { name: 'call-operation', meta: { progressToken: 'p1' } })
    expect(type).toMatch(/^text\/event-stream/)
    const progress = messages.filter((message) => message.method === 'notifications/progress').map((message) => message.params)
    expect(progress.length).toBeGreaterThan(0)
    expect(progress[0]).toMatchObject({ progressToken: 'p1', total: 40, message: `${PRODUCT_NAME} is working on the answer.` })
    const values = progress.map((params) => params?.progress as number)
    expect(values).toEqual([...values].sort((a, b) => a - b))
    expect(new Set(values).size).toBe(values.length)
    const result = last(messages).result as unknown as ToolText
    expect(result.isError).toBeUndefined()
    expect(result).not.toHaveProperty('structuredContent')
    expect(result.content[0].text).toContain(`id: ${ASK_ID}`)
    expect(result.content[0].text).toContain('state: completed')
    expect(calls('agent-ask-create')[0][1]).toMatchObject({ body: { waitSeconds: 0 } })
    for (const [, input] of calls('agent-ask-get')) {
      expect(input).toMatchObject({ params: { id: ASK_ID } })
      expect((input.query as { waitSeconds: number }).waitSeconds).toBeLessThanOrEqual(5)
    }
  })

  it('streams progress for the merged agent-ask too, its act asked or left out', async () => {
    for (const input of [{ act: 'ask', body: { question: 'Q' } }, { body: { question: 'Q' } }]) {
      const { messages } = await modern(
        'tools/call',
        { name: 'call-operation', arguments: { name: 'agent-ask', input } },
        { name: 'call-operation', meta: { progressToken: 'p' } },
      )
      expect(messages.some((message) => message.method === 'notifications/progress')).toBe(true)
    }
    expect(calls('agent-ask-create').map(([, input]) => input.body)).toEqual([
      { question: 'Q', waitSeconds: 0 },
      { question: 'Q', waitSeconds: 0 },
    ])
  })

  it('reports against the waitSeconds the caller asked for', async () => {
    const { messages } = await modern('tools/call', askCall({ body: { question: 'Q', waitSeconds: 12 } }), {
      name: 'call-operation',
      meta: { progressToken: 7 },
    })
    expect(messages.find((message) => message.method === 'notifications/progress')?.params).toMatchObject({ progressToken: 7, total: 12 })
  })

  it('without a progress token is today’s single call: one JSON body, the route’s own wait', async () => {
    const { type, messages } = await modern('tools/call', askCall(), { name: 'call-operation' })
    expect(type).toMatch(/^application\/json/)
    expect(messages).toHaveLength(1)
    expect(calls('agent-ask-create')).toHaveLength(1)
    expect(calls('agent-ask-create')[0][1]).toEqual({ body: { question: 'Wie hoch darf die Attika sein?' } })
    expect(calls('agent-ask-get')).toHaveLength(0)
  })

  it('refuses an input it cannot take exactly as today, before anything is stored', async () => {
    const { messages } = await modern('tools/call', askCall({ body: { question: '' } }), {
      name: 'call-operation',
      meta: { progressToken: 'p' },
    })
    const result = last(messages).result as { isError: boolean; content: { text: string }[] }
    expect(result.isError).toBe(true)
    expect(result.content[0].text).toMatch(/question/)
    expect(calls('agent-ask-create').map(([, input]) => input)).toEqual([{ body: { question: '' } }])
    expect(calls('agent-ask-get')).toHaveLength(0)
  })
})

describe('a later page of an answer', () => {
  it('is left to call-operation, which pages it, instead of being taken for a field of the question', () => {
    expect(askCreateInputOf('agent-ask', { question: 'Wie breit?', idempotencyKey: 'k-1' })).not.toBeNull()
    expect(askCreateInputOf('agent-ask', { question: 'Wie breit?', idempotencyKey: 'k-1', answerPage: 2 })).toBeNull()
  })
})

describe('every other call answers one JSON body', () => {
  it.each([
    ['server/discover', {}, undefined],
    ['tools/list', {}, undefined],
    ['tools/call', { name: 'call-operation', arguments: { name: 'project-list', input: {} } }, 'call-operation'],
    ['tools/call', { name: 'search-operations', arguments: { query: 'ask the agent' } }, 'search-operations'],
    ['resources/list', {}, undefined],
    ['prompts/list', {}, undefined],
  ])('%s %j', async (method, params, name) => {
    const { type, messages } = await modern(method, params, { name, meta: { progressToken: 'p' } })
    expect(type).toMatch(/^application\/json/)
    expect(messages).toHaveLength(1)
    expect(last(messages).error).toBeUndefined()
  })
})

describe('the tasks extension (SEP-2663)', () => {
  it('is advertised on the 2026-07-28 era to an agent that may ask the in-product agent, and to nobody else', async () => {
    const offered = await modern('server/discover', {})
    expect((last(offered.messages).result as { capabilities: { extensions?: object } }).capabilities.extensions).toMatchObject({
      [TASKS_EXTENSION]: {},
    })
    const own = await modern('server/discover', {}, { principal: inProduct })
    expect((last(own.messages).result as { capabilities: { extensions?: object } }).capabilities.extensions).toBeUndefined()
  })

  it('answers a call that declares tasks with a CreateTaskResult, the ask id as its task id', async () => {
    const { type, messages } = await modern('tools/call', askCall(), { name: 'call-operation', capabilities: TASKS })
    expect(type).toMatch(/^application\/json/)
    expect(last(messages).result).toMatchObject({
      resultType: 'task',
      taskId: ASK_ID,
      status: 'working',
      createdAt: '2026-10-22T10:00:00.000Z',
      lastUpdatedAt: '2026-10-22T10:00:05.000Z',
      ttlMs: null,
      pollIntervalMs: 10_000,
    })
    expect(calls('agent-ask-create')[0][1]).toMatchObject({ body: { waitSeconds: 0 } })
    expect(calls('agent-ask-get')).toHaveLength(0)
  })

  it('answers an ask that ended at once as the call it was, not as a task', async () => {
    askRoutes([], 'rejected')
    const { messages } = await modern('tools/call', askCall(), { name: 'call-operation', capabilities: TASKS })
    const result = last(messages).result as unknown as ToolText & { resultType: string }
    expect(result.resultType).toBe('complete')
    expect(result.content[0].text).toContain('state: rejected')
  })

  it('reads a working ask as a working task, and a finished one with the tool result inline', async () => {
    askRoutes(['working', 'completed'])
    const working = await modern('tasks/get', { taskId: ASK_ID }, { name: ASK_ID, capabilities: TASKS })
    expect(last(working.messages).result).toMatchObject({ resultType: 'complete', taskId: ASK_ID, status: 'working', pollIntervalMs: 10_000 })
    expect(last(working.messages).result).not.toHaveProperty('result')
    const done = await modern('tasks/get', { taskId: ASK_ID }, { name: ASK_ID, capabilities: TASKS })
    const task = last(done.messages).result as { status: string; result: ToolText }
    expect(task.status).toBe('completed')
    expect(task.result.content[0].text).toContain('Höchstens 1,20 m.')
    expect(calls('agent-ask-get')[0][1]).toEqual({ params: { id: ASK_ID }, query: { waitSeconds: 0 } })
  })

  it('reads a canceled ask as a cancelled task', async () => {
    askRoutes(['canceled'])
    const { messages } = await modern('tasks/get', { taskId: ASK_ID }, { name: ASK_ID, capabilities: TASKS })
    expect(last(messages).result).toMatchObject({ status: 'cancelled' })
  })

  it('answers -32602 for an id that names no ask of this person’s, as the route’s 404 says', async () => {
    vi.mocked(callOperation).mockResolvedValue({ status: 404, ok: false, body: { error: 'Ask not found', code: 'NOT_FOUND' } })
    const { messages } = await modern('tasks/get', { taskId: ASK_ID }, { name: ASK_ID, capabilities: TASKS })
    expect(last(messages).error?.code).toBe(-32602)
    const malformed = await modern('tasks/get', { taskId: 'not-an-ask' }, { name: 'not-an-ask', capabilities: TASKS })
    expect(last(malformed.messages).error?.code).toBe(-32602)
  })

  it('answers -32021 to a task request that does not declare the extension', async () => {
    const { messages } = await modern('tasks/get', { taskId: ASK_ID }, { name: ASK_ID })
    expect(last(messages).error?.code).toBe(-32021)
    expect(calls('agent-ask-get')).toHaveLength(0)
  })

  it('cancels through agent-ask-cancel and acknowledges, also an ask that had already ended', async () => {
    const { messages } = await modern('tasks/cancel', { taskId: ASK_ID }, { name: ASK_ID, capabilities: TASKS })
    expect(last(messages).result).toMatchObject({ resultType: 'complete' })
    expect(calls('agent-ask-cancel')[0][1]).toEqual({ params: { id: ASK_ID } })
    vi.mocked(callOperation).mockResolvedValue({ status: 409, ok: false, body: { error: 'The ask has already ended (completed).' } })
    const ended = await modern('tasks/cancel', { taskId: ASK_ID }, { name: ASK_ID, capabilities: TASKS })
    expect(last(ended.messages).error).toBeUndefined()
  })

  it('is not served to the in-product agent’s own client, whose writes are proposals', async () => {
    const { messages } = await modern('tasks/get', { taskId: ASK_ID }, { name: ASK_ID, capabilities: TASKS, principal: inProduct })
    expect(last(messages).error?.code).toBe(-32601)
  })
})

describe('listening to a task (notifications/tasks)', () => {
  const listenFor = (taskIds: unknown[], capabilities: object = TASKS) =>
    modern('subscriptions/listen', { notifications: { taskIds } }, { capabilities })

  it('acknowledges the ask, pushes its state now and on each change, and closes once it ended', async () => {
    askRoutes(['working', 'completed'])
    const { type, messages } = await listenFor([ASK_ID])
    expect(type).toMatch(/^text\/event-stream/)
    expect(messages[0]).toMatchObject({
      method: 'notifications/subscriptions/acknowledged',
      params: { notifications: { taskIds: [ASK_ID] }, _meta: { 'io.modelcontextprotocol/subscriptionId': 1 } },
    })
    const pushed = messages.filter((m) => m.method === 'notifications/tasks').map((m) => m.params as { status: string; result?: ToolText })
    expect(pushed.map((task) => task.status)).toEqual(['working', 'completed'])
    expect(pushed[1].result?.content[0].text).toContain('Höchstens 1,20 m.')
    expect(last(messages).result).toMatchObject({ resultType: 'complete', _meta: { 'io.modelcontextprotocol/subscriptionId': 1 } })
    expect(calls('agent-ask-get').map(([, input]) => input.query)).toEqual([{ waitSeconds: 0 }, { waitSeconds: 15 }])
  })

  it('drops an id that names no ask of this person’s from the acknowledgement and closes', async () => {
    vi.mocked(callOperation).mockResolvedValue({ status: 404, ok: false, body: { error: 'Ask not found', code: 'NOT_FOUND' } })
    const { messages } = await listenFor([ASK_ID, 'not-an-ask'])
    expect(messages[0].params).toMatchObject({ notifications: { taskIds: [] } })
    expect(messages.filter((m) => m.method === 'notifications/tasks')).toHaveLength(0)
    expect(last(messages).result).toMatchObject({ resultType: 'complete' })
  })

  it('ends without a result when a read fails, so the client listens again instead of taking the ask for ended', async () => {
    let reads = 0
    vi.mocked(callOperation).mockImplementation(async (op) => {
      if (op.name !== 'agent-ask-get') return { status: 200, ok: true, body: {} }
      reads += 1
      return reads === 1 ? { status: 200, ok: true, body: view('working') } : { status: 500, ok: false, body: { error: 'database unavailable' } }
    })
    const { messages } = await listenFor([ASK_ID])
    expect(messages.filter((m) => m.method === 'notifications/tasks').map((m) => (m.params as { status: string }).status)).toEqual(['working'])
    expect(messages.some((m) => m.result !== undefined)).toBe(false)
  })

  it('ends as soon as the read of one ask fails, although another still runs', async () => {
    const other = '1d7b3a5e-7c1c-4a4e-9a63-6a4a1f5f1c22'
    let reads = 0
    vi.mocked(callOperation).mockImplementation(async (_op, input) => {
      const id = (input.params as { id: string }).id
      await new Promise((resolve) => setTimeout(resolve, 5))
      if (id === ASK_ID && ++reads === 2) return { status: 503, ok: false, body: { error: 'database unavailable' } }
      return { status: 200, ok: true, body: { ...view('working'), id } }
    })
    const { messages } = await listenFor([ASK_ID, other])
    expect(messages.some((m) => m.result !== undefined)).toBe(false)
  })

  it('delivers nothing more once the person has left the office', async () => {
    askRoutes(['working', 'completed'])
    vi.mocked(membershipNow).mockResolvedValueOnce('left')
    const { messages } = await listenFor([ASK_ID])
    expect(messages.filter((m) => m.method === 'notifications/tasks').map((m) => (m.params as { status: string }).status)).toEqual(['working'])
  })

  it('delivers the end only once the person is known to be a member again', async () => {
    askRoutes(['working', 'completed'])
    vi.mocked(membershipNow).mockResolvedValueOnce('unknown').mockResolvedValueOnce('left')
    const refused = await listenFor([ASK_ID])
    expect(refused.messages.filter((m) => m.method === 'notifications/tasks')).toHaveLength(1)
    askRoutes(['working', 'completed'])
    vi.mocked(membershipNow).mockResolvedValueOnce('unknown')
    const { messages } = await listenFor([ASK_ID])
    expect(messages.filter((m) => m.method === 'notifications/tasks').map((m) => (m.params as { status: string }).status)).toEqual(['working', 'completed'])
  })

  it('answers a JSON-RPC error, not a bare 500, when the first read fails', async () => {
    vi.mocked(callOperation).mockResolvedValue({ status: 500, ok: false, body: { error: 'database unavailable' } })
    const { messages } = await listenFor([ASK_ID])
    expect(last(messages).error?.code).toBe(-32603)
  })

  it('answers -32021 to a client that does not declare the tasks extension', async () => {
    const { status, messages } = await listenFor([ASK_ID], {})
    expect(status).toBe(400)
    expect(last(messages).error?.code).toBe(-32021)
    expect(calls('agent-ask-get')).toHaveLength(0)
  })

  it(`refuses more than ${MAX_LISTENED_TASKS} task ids in one listen`, async () => {
    const { messages } = await listenFor(Array.from({ length: MAX_LISTENED_TASKS + 1 }, () => ASK_ID))
    expect(last(messages).error?.code).toBe(-32602)
  })
})

describe('the 2026-07-28 list results', () => {
  it('carries cache hints: the person’s surface and guide for minutes, private', async () => {
    const discover = last((await modern('server/discover', {})).messages).result
    expect(discover).toMatchObject({ ttlMs: 600_000, cacheScope: 'private' })
    const tools = last((await modern('tools/list', {})).messages).result
    expect(tools).toMatchObject({ ttlMs: 600_000, cacheScope: 'private' })
    const guide = last((await modern('resources/read', { uri: 'workspace://guide' }, { name: 'workspace://guide' })).messages).result
    expect(guide).toMatchObject({ ttlMs: 600_000, cacheScope: 'private' })
  })

  it('lists the tools in the same order every time', async () => {
    const names = async () =>
      ((last((await modern('tools/list', {})).messages).result as { tools: { name: string }[] }).tools).map((tool) => tool.name)
    expect(await names()).toEqual(await names())
  })
})

describe('the 2025-era path', () => {
  it('ignores a progress token and answers today’s single JSON call', async () => {
    const response = await handler.fetch(
      new Request('https://app.example.test/api/mcp', {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json', 'mcp-protocol-version': '2025-11-25' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { ...askCall(), _meta: { progressToken: 'p' } } }),
      }),
      { authInfo: { token: '', clientId: 'c', scopes: [], extra: { principal: outside } } },
    )
    expect(response.headers.get('content-type')).toMatch(/^application\/json/)
    expect(calls('agent-ask-create')).toHaveLength(1)
    expect(calls('agent-ask-create')[0][1]).toEqual({ body: { question: 'Wie hoch darf die Attika sein?' } })
    expect(calls('agent-ask-get')).toHaveLength(0)
  })
})

describe('the AI mark on an answer', () => {
  it('marks the answer streamed after progress', async () => {
    const { messages } = await modern('tools/call', askCall(), { name: 'call-operation', meta: { progressToken: 'p1' } })
    const result = last(messages).result as unknown as ToolText
    expect(result.content[0].text).toContain('state: completed')
    expect(result._meta).toMatchObject(AI_GENERATED_META)
  })

  it('marks the answer a finished task carries inline', async () => {
    askRoutes(['completed'])
    const done = await modern('tasks/get', { taskId: ASK_ID }, { name: ASK_ID, capabilities: TASKS })
    const task = last(done.messages).result as { result: { _meta?: Record<string, unknown> } }
    expect(task.result._meta).toMatchObject(AI_GENERATED_META)
  })

  it('does not mark an ask that has no answer yet, nor a plain read', async () => {
    askRoutes([], 'working')
    const pending = await modern('tools/call', askCall(), { name: 'call-operation' })
    const result = last(pending.messages).result as unknown as ToolText
    expect(result.content[0].text).toMatch(/^Started: .*[\s\S]*^Follow it: read-operation/m)
    expect(result._meta?.aiGenerated).toBeUndefined()

    const read = await modern('tools/call', { name: 'call-operation', arguments: { name: 'project-list', input: {} } }, { name: 'call-operation' })
    expect((last(read.messages).result as { _meta?: Record<string, unknown> })._meta?.aiGenerated).toBeUndefined()
  })
})
