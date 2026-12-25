/**
 * @vitest-environment node
 */

import { webcrypto } from 'node:crypto'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/agent-api/principal', async (original) => ({
  ...(await original<typeof import('@/lib/agent-api/principal')>()),
  resolvePrincipal: vi.fn(),
}))
vi.mock('@/lib/limits', async (original) => ({
  ...(await original<typeof import('@/lib/limits')>()),
  enforceLimit: vi.fn(),
}))
vi.mock('@/lib/limits/enforce', async (original) => ({
  ...(await original<typeof import('@/lib/limits/enforce')>()),
  enforceLimit: vi.fn(async () => undefined),
}))
vi.mock('@/lib/auth/pinned-session', async (original) => ({
  ...(await original<typeof import('@/lib/auth/pinned-session')>()),
  MEMBERSHIP_RETRY_MS: 1,
  membershipNow: vi.fn(async () => 'member'),
}))
vi.mock('@/lib/agent-asks/service', () => ({ askAgent: vi.fn(), getAsk: vi.fn(), cancelAsk: vi.fn() }))
vi.mock('@/lib/agent-api/telemetry', async (original) => ({
  ...(await original<typeof import('@/lib/agent-api/telemetry')>()),
  recordOperationCalled: vi.fn(),
}))

import { ConflictError, NotFoundError } from '@/lib/api/errors'
import { membershipNow } from '@/lib/auth/pinned-session'
import type { AuthorizedSession } from '@/lib/auth/types'
import { actingDoor, actingReaderIsAgent } from '@/lib/agent-api/acting-session'
import { resolvePrincipal, type AgentPrincipal } from '@/lib/agent-api/principal'
import { recordOperationCalled } from '@/lib/agent-api/telemetry'
import { enforceLimit, MCP_REQUEST_LIMIT, memberSubject } from '@/lib/limits'
import type { AskView } from '@/lib/agent-asks/ask-wire'
import { askAgent, cancelAsk, getAsk } from '@/lib/agent-asks/service'
import { POST } from './route'
import { PRODUCT_NAME } from '@/lib/brand'

const URL_ = 'https://app.example.test/api/a2a'
const ID = '22222222-2222-4222-8222-222222222222'
const THREAD = 's_11111111_1111_4111_8111_111111111111'

const SESSION: AuthorizedSession = {
  userId: 'user_anna',
  email: 'anna@example.at',
  name: 'Anna Weber',
  accessToken: '',
  organizationId: 'org_1',
  organizationMembershipId: 'om_1',
  role: 'member',
  permissions: [],
  featureFlags: ['agent-requests'],
}

const PERSON: AgentPrincipal = { actor: 'external_agent', credential: 'person', session: SESSION, clientId: 'claude', scopes: [] }

const view = (over: Partial<AskView> = {}): AskView => ({
  id: ID,
  conversationId: THREAD,
  projectId: null,
  state: 'completed',
  question: 'Welche Fluchtweglänge gilt?',
  reason: null,
  answer: { messageId: '33333333-3333-4333-8333-333333333333', text: 'Höchstens 40 m.' },
  documents: [],
  createdAt: '2026-10-21T09:00:00.000Z',
  updatedAt: '2026-10-21T09:00:30.000Z',
  endedAt: '2026-10-21T09:00:30.000Z',
  pollAfterSeconds: null,
  ...over,
})

function rpc(method: string, params: unknown, headers: Record<string, string> = {}): Request {
  return new Request(URL_, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer token', ...headers },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  })
}

const V1 = { 'A2A-Version': '1.0' }

const userMessage = (text: string, extra: Record<string, unknown> = {}) => ({
  messageId: 'msg-1',
  role: 'ROLE_USER',
  parts: [{ text }],
  ...extra,
})

const legacyMessage = (text: string, extra: Record<string, unknown> = {}) => ({
  kind: 'message',
  messageId: 'msg-1',
  role: 'user',
  parts: [{ kind: 'text', text }],
  ...extra,
})

type Envelope = { result?: Record<string, unknown>; error?: { code: number; message: string } }

beforeAll(() => {
  vi.stubGlobal('crypto', webcrypto)
})

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(askAgent).mockReset()
  vi.stubEnv('WORKOS_AUTHKIT_DOMAIN', 'auth.example.test')
  vi.stubEnv('MCP_RESOURCE_URL', 'https://app.example.test/api/mcp')
  vi.mocked(resolvePrincipal).mockResolvedValue(PERSON)
  vi.mocked(askAgent).mockResolvedValue(view())
  vi.mocked(getAsk).mockResolvedValue(view())
})

describe('who is turned away', () => {
  it('passes the bearer challenge through, so the client can start OAuth', async () => {
    vi.mocked(resolvePrincipal).mockResolvedValue({
      kind: 'challenge',
      response: new Response(null, { status: 401, headers: { 'www-authenticate': 'Bearer resource_metadata="x"' } }),
    })
    const response = await POST(rpc('SendMessage', { message: userMessage('Hallo?') }, V1))
    expect(response.status).toBe(401)
    expect(askAgent).not.toHaveBeenCalled()
    expect(enforceLimit).not.toHaveBeenCalled()
  })

  it('answers a JSON 503 the agent can retry when WorkOS does not answer', async () => {
    vi.mocked(resolvePrincipal).mockRejectedValueOnce(new Error('fetch failed: api.workos.com'))
    const response = await POST(rpc('SendMessage', { message: userMessage('Hallo?') }, V1))
    expect(response.status).toBe(503)
    expect(await response.json()).toMatchObject({ code: 'SERVICE_UNAVAILABLE' })
    expect(askAgent).not.toHaveBeenCalled()
  })

  it('refuses the agent’s own credential: the agent never asks the agent', async () => {
    vi.mocked(resolvePrincipal).mockResolvedValue({ ...PERSON, actor: 'piloti', credential: 'turn', clientId: null })
    const response = await POST(rpc('SendMessage', { message: userMessage('Hallo?') }, V1))
    expect(response.status).toBe(403)
    expect((await response.json()).error).toContain(`${PRODUCT_NAME} cannot ask ${PRODUCT_NAME}`)
    expect(askAgent).not.toHaveBeenCalled()
  })

  it('rejects a browser origin that is not the app', async () => {
    const response = await POST(rpc('SendMessage', { message: userMessage('Hallo?') }, { ...V1, origin: 'https://evil.example' }))
    expect(response.status).toBe(403)
    expect(resolvePrincipal).not.toHaveBeenCalled()
  })

  it('charges the agent door’s budget once, to the member', async () => {
    await POST(rpc('GetTask', { id: ID }, V1))
    expect(enforceLimit).toHaveBeenCalledTimes(1)
    expect(enforceLimit).toHaveBeenCalledWith(MCP_REQUEST_LIMIT, memberSubject(SESSION))
  })
})

describe('A2A 1.0', () => {
  it('SendMessage asks the agent as the person and answers the completed task with its answer', async () => {
    const response = await POST(
      rpc('SendMessage', { message: userMessage('Welche Fluchtweglänge gilt?', { metadata: { projectId: '44444444-4444-4444-8444-444444444444' } }) }, V1),
    )
    const body = (await response.json()) as Envelope
    expect(askAgent).toHaveBeenCalledWith(SESSION, {
      question: 'Welche Fluchtweglänge gilt?',
      projectId: '44444444-4444-4444-8444-444444444444',
    })
    const task = body.result?.task as Record<string, unknown>
    expect(task).toMatchObject({ id: ID, contextId: THREAD, status: { state: 'TASK_STATE_COMPLETED' } })
    expect(task.artifacts).toEqual([
      expect.objectContaining({ artifactId: '33333333-3333-4333-8333-333333333333', name: 'answer', parts: [expect.objectContaining({ text: 'Höchstens 40 m.' })] }),
    ])
  })

  it('a follow-up names the conversation as contextId', async () => {
    await POST(rpc('SendMessage', { message: userMessage('Und im Keller?', { contextId: THREAD }) }, V1))
    expect(askAgent).toHaveBeenCalledWith(SESSION, { question: 'Und im Keller?', conversationId: THREAD })
  })

  it('returnImmediately asks with no wait and answers the task as it stands', async () => {
    vi.mocked(askAgent).mockResolvedValue(view({ state: 'working', answer: null, endedAt: null, pollAfterSeconds: 10 }))
    const response = await POST(
      rpc('SendMessage', { message: userMessage('Lang?'), configuration: { returnImmediately: true } }, V1),
    )
    const body = (await response.json()) as Envelope
    expect(askAgent).toHaveBeenCalledWith(SESSION, { question: 'Lang?', waitSeconds: 0 })
    expect(body.result?.task).toMatchObject({ status: { state: 'TASK_STATE_WORKING' } })
    expect(getAsk).not.toHaveBeenCalled()
  })

  it('a contextId the client made up starts a new conversation, whose id the task carries', async () => {
    const body = (await (
      await POST(rpc('SendMessage', { message: userMessage('Hallo?', { contextId: 'b3f1c2d4-ctx-from-client' }) }, V1))
    ).json()) as Envelope
    expect(askAgent).toHaveBeenCalledWith(SESSION, { question: 'Hallo?' })
    expect(body.result?.task).toMatchObject({ contextId: THREAD, status: { state: 'TASK_STATE_COMPLETED' } })
  })

  it('a contextId shaped like ours that no ask of the person started starts a new conversation too', async () => {
    const unknown = 's_99999999_9999_4999_8999_999999999999'
    vi.mocked(askAgent)
      .mockRejectedValueOnce(new NotFoundError('No ask of yours started that conversation.'))
      .mockResolvedValueOnce(view())
    const body = (await (await POST(rpc('SendMessage', { message: userMessage('Hallo?', { contextId: unknown }) }, V1))).json()) as Envelope
    expect(vi.mocked(askAgent).mock.calls.map(([, input]) => input)).toEqual([
      { question: 'Hallo?', conversationId: unknown },
      { question: 'Hallo?' },
    ])
    expect(body.result?.task).toMatchObject({ contextId: THREAD })
  })

  it('runs the ask route with the agent as its reader, so a refusal reaches the client in English', async () => {
    let agentReads: boolean | null = null
    vi.mocked(askAgent).mockImplementation(async () => {
      agentReads = actingReaderIsAgent()
      return view()
    })
    await POST(rpc('SendMessage', { message: userMessage('Hallo?') }, V1))
    expect(agentReads).toBe(true)
  })

  it('runs the ask route behind the A2A door, so its turn is filed under that door', async () => {
    let door: ReturnType<typeof actingDoor> | null = null
    vi.mocked(askAgent).mockImplementation(async () => {
      door = actingDoor()
      return view()
    })
    await POST(rpc('SendMessage', { message: userMessage('Hallo?') }, V1))
    expect(door).toEqual({ door: 'a2a', sessionSource: 'mcp' })
  })

  it('records each method’s call on the agent door, door a2a, and not the polls it waits with', async () => {
    vi.mocked(askAgent).mockResolvedValue(view({ state: 'working', answer: null, endedAt: null, pollAfterSeconds: 10 }))
    await POST(rpc('SendMessage', { message: userMessage('Lang?') }, V1))
    expect(getAsk).toHaveBeenCalled()
    expect(recordOperationCalled).toHaveBeenCalledTimes(1)
    expect(recordOperationCalled).toHaveBeenCalledWith(
      expect.objectContaining({ principal: PERSON, door: 'a2a' }),
      expect.objectContaining({ operation: 'agent-ask-create', domain: 'conversations', decision: 'run', status: 202 }),
    )
  })

  it('answers a body that is not JSON with the JSON-RPC parse error', async () => {
    const request = new Request(URL_, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer token', ...V1 },
      body: '{"jsonrpc": "2.0", "method": ',
    })
    const body = (await (await POST(request)).json()) as Envelope
    expect(body.error?.code).toBe(-32700)
    expect(askAgent).not.toHaveBeenCalled()
  })

  it('a blocking SendMessage polls until the task ends', async () => {
    vi.mocked(askAgent).mockResolvedValue(view({ state: 'working', answer: null, endedAt: null, pollAfterSeconds: 10 }))
    const response = await POST(rpc('SendMessage', { message: userMessage('Lang?') }, V1))
    const body = (await response.json()) as Envelope
    expect(getAsk).toHaveBeenCalledWith(SESSION, ID, 40)
    expect(body.result?.task).toMatchObject({ status: { state: 'TASK_STATE_COMPLETED' } })
  })

  it('refuses a file part: the agent reads files from the workspace', async () => {
    const message = { messageId: 'm', role: 'ROLE_USER', parts: [{ url: 'https://x.test/a.pdf', mediaType: 'application/pdf' }] }
    const body = (await (await POST(rpc('SendMessage', { message }, V1))).json()) as Envelope
    expect(body.error?.code).toBe(-32005)
    expect(askAgent).not.toHaveBeenCalled()
  })

  it('GetTask of an ask that is not the person’s is TaskNotFound', async () => {
    vi.mocked(getAsk).mockRejectedValue(new NotFoundError('Ask not found'))
    const body = (await (await POST(rpc('GetTask', { id: ID }, V1))).json()) as Envelope
    expect(body.error?.code).toBe(-32001)
  })

  it('CancelTask of an ask that ended is TaskNotCancelable', async () => {
    vi.mocked(cancelAsk).mockRejectedValue(new ConflictError('The ask has already ended (completed).'))
    const body = (await (await POST(rpc('CancelTask', { id: ID }, V1))).json()) as Envelope
    expect(body.error?.code).toBe(-32002)
  })

  it('CancelTask stops the ask', async () => {
    vi.mocked(cancelAsk).mockResolvedValue(view({ state: 'canceled', answer: null }))
    const body = (await (await POST(rpc('CancelTask', { id: ID }, V1))).json()) as Envelope
    expect(cancelAsk).toHaveBeenCalledWith(SESSION, ID)
    expect(body.result).toMatchObject({ id: ID, status: { state: 'TASK_STATE_CANCELED' } })
  })

  it('a version it does not speak is VersionNotSupported', async () => {
    const body = (await (await POST(rpc('GetTask', { id: ID }, { 'A2A-Version': '2.0' }))).json()) as Envelope
    expect(body.error?.code).toBe(-32009)
  })

  const streamed = async (response: Response) =>
    (await response.text())
      .split('\n')
      .filter((line) => line.startsWith('data: '))
      .map((line) => JSON.parse(line.slice('data: '.length)) as Envelope)

  it('SendStreamingMessage opens with the working task, then the artifact and the end', async () => {
    vi.mocked(askAgent).mockResolvedValue(view({ state: 'working', answer: null, endedAt: null, pollAfterSeconds: 10 }))
    const response = await POST(rpc('SendStreamingMessage', { message: userMessage('Welche Fluchtweglänge gilt?') }, V1))
    expect(response.headers.get('content-type')).toBe('text/event-stream')
    const events = await streamed(response)
    expect(askAgent).toHaveBeenCalledWith(SESSION, { question: 'Welche Fluchtweglänge gilt?', waitSeconds: 0 })
    expect(events.map((event) => Object.keys(event.result ?? {})[0])).toEqual(['task', 'artifactUpdate', 'statusUpdate'])
    expect(events[0]?.result).toMatchObject({ task: { status: { state: 'TASK_STATE_WORKING' } } })
    expect(events.at(-1)?.result).toMatchObject({ statusUpdate: { status: { state: 'TASK_STATE_COMPLETED' } } })
  })

  it('a person who left the office gets an error on the stream, and no answer', async () => {
    vi.mocked(askAgent).mockResolvedValue(view({ state: 'working', answer: null, endedAt: null, pollAfterSeconds: 10 }))
    vi.mocked(membershipNow).mockResolvedValueOnce('left')
    const events = await streamed(await POST(rpc('SendStreamingMessage', { message: userMessage('Welche Fluchtweglänge gilt?') }, V1)))
    expect(events).toHaveLength(2)
    expect(events[1]).toMatchObject({ id: 1, error: { code: expect.any(Number) } })
  })

  it('tells nobody the answer until WorkOS says they are still a member, blocking or streamed', async () => {
    vi.mocked(askAgent).mockResolvedValue(view({ state: 'working', answer: null, endedAt: null, pollAfterSeconds: 10 }))
    for (const method of ['SendMessage', 'SendStreamingMessage']) {
      vi.mocked(membershipNow).mockResolvedValueOnce('unknown').mockResolvedValueOnce('left')
      const body = await (await POST(rpc(method, { message: userMessage('Welche Fluchtweglänge gilt?') }, V1))).text()
      expect(body).toContain('"error"')
      expect(body).not.toContain('"artifact')
    }
  })

  it('answers a body of `null` with a JSON-RPC error', async () => {
    const request = new Request(URL_, { method: 'POST', headers: { 'content-type': 'application/json', ...V1 }, body: 'null' })
    expect((await (await POST(request)).json()).error.code).toBe(-32600)
  })

  it('a stream of an ask that ended at once is the whole task, artifacts included, and nothing after it', async () => {
    const events = await streamed(await POST(rpc('SendStreamingMessage', { message: userMessage('Kurz?') }, V1)))
    expect(events).toHaveLength(1)
    const task = events[0]?.result?.task as Record<string, unknown>
    expect(task).toMatchObject({ status: { state: 'TASK_STATE_COMPLETED' } })
    expect(task.artifacts).toEqual([expect.objectContaining({ name: 'answer' })])
  })
})

describe('A2A 0.3, for clients that send no version', () => {
  it('message/send answers the task in the 0.3 shape', async () => {
    const response = await POST(rpc('message/send', { message: legacyMessage('Welche Fluchtweglänge gilt?') }))
    const body = (await response.json()) as Envelope
    expect(askAgent).toHaveBeenCalledWith(SESSION, { question: 'Welche Fluchtweglänge gilt?' })
    expect(body.result).toMatchObject({ kind: 'task', id: ID, contextId: THREAD, status: { state: 'completed' } })
  })

  it('message/send with blocking false asks with no wait', async () => {
    vi.mocked(askAgent).mockResolvedValue(view({ state: 'working', answer: null, endedAt: null, pollAfterSeconds: 10 }))
    const body = (await (
      await POST(rpc('message/send', { message: legacyMessage('Lang?'), configuration: { blocking: false } }))
    ).json()) as Envelope
    expect(askAgent).toHaveBeenCalledWith(SESSION, { question: 'Lang?', waitSeconds: 0 })
    expect(body.result).toMatchObject({ kind: 'task', status: { state: 'working' } })
    expect(getAsk).not.toHaveBeenCalled()
  })

  it('GetTask reads the task as it stands, without the route’s default wait', async () => {
    await POST(rpc('GetTask', { id: ID }, V1))
    expect(getAsk).toHaveBeenCalledWith(SESSION, ID, 0)
  })
})
