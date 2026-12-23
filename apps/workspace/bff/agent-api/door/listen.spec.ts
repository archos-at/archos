/**
 * @vitest-environment node
 */
import { webcrypto } from 'node:crypto'
import {
  CLIENT_CAPABILITIES_META_KEY,
  CLIENT_INFO_META_KEY,
  PROTOCOL_VERSION_META_KEY,
  ProtocolError,
  ProtocolErrorCode,
  SERVER_INFO_META_KEY,
  SUBSCRIPTION_ID_META_KEY,
  type AuthInfo,
} from '@modelcontextprotocol/server'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import * as pinnedSession from '@/lib/auth/pinned-session'
import type { EventTransport } from '@/lib/events/bus'
import { __setHubTransportForTests, hubStats } from '@/lib/realtime/hub'
import { publishToUser } from '@/lib/events/bus'
import { publishProjectChanged, publishProjectListChanged } from '@/lib/realtime/door-events'
import * as askCalls from '../ask-calls'
import * as discovery from '../discovery'
import type { DoorTask } from '../door-task'
import { buildMcpServer, createAgentDoorHandler } from '../mcp-server'
import type { AgentPrincipal } from '../principal'
import { STREAMS_PER_MEMBER, openStreamsOf } from './open-streams'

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
const otherOffice: AgentPrincipal = { ...outside, session: { ...session, organizationId: 'org_2', userId: 'user_2' } }

const READABLE = new Set(['p-1'])

beforeAll(() => {
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true })
})

beforeEach(async () => {
  await __setHubTransportForTests(null)
  vi.spyOn(discovery, 'readOperationBody').mockImplementation(async (_ctx, _name, input) => {
    const id = String((input.params as { id?: string } | undefined)?.id)
    return READABLE.has(id) ? { body: { project: { id } } } : { refusal: 'project-get was refused (HTTP 403).', status: 404 }
  })
})

afterEach(() => {
  vi.restoreAllMocks()
})

const authInfoFor = (principal: AgentPrincipal): AuthInfo => ({ token: '', clientId: 'c', scopes: [], extra: { principal } })

function modernRequest(method: string, params: Record<string, unknown>, signal?: AbortSignal, capabilities: object = {}): Request {
  return new Request('https://app.example.test/api/mcp', {
    method: 'POST',
    signal,
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'mcp-protocol-version': '2026-07-28',
      'mcp-method': method,
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 7,
      method,
      params: {
        ...params,
        _meta: {
          [PROTOCOL_VERSION_META_KEY]: '2026-07-28',
          [CLIENT_INFO_META_KEY]: { name: 'test', version: '1' },
          [CLIENT_CAPABILITIES_META_KEY]: capabilities,
        },
      },
    }),
  })
}

interface Frame {
  method?: string
  params?: Record<string, unknown>
}

function framesOf(response: Response) {
  const reader = response.body!.getReader()
  const decoder = new TextDecoder()
  const all: Frame[] = []
  let buffer = ''
  return {
    async until(stop: (all: Frame[]) => boolean): Promise<Frame[]> {
      while (!stop(all)) {
        const { value, done } = await reader.read()
        if (done) throw new Error(`the stream ended after ${JSON.stringify(all)}`)
        const chunks = (buffer + decoder.decode(value, { stream: true })).split('\n\n')
        buffer = chunks.pop() ?? ''
        for (const chunk of chunks) {
          const data = chunk.split('\n').find((line) => line.startsWith('data:'))
          if (data) all.push(JSON.parse(data.slice(5)) as Frame)
        }
      }
      return all
    },
    close: () => void reader.cancel().catch(() => undefined),
  }
}

const listen = (handler: ReturnType<typeof createAgentDoorHandler>, principal: AgentPrincipal, notifications: Record<string, unknown>) =>
  handler.fetch(modernRequest('subscriptions/listen', { notifications }), { authInfo: authInfoFor(principal) })

const acknowledged = (all: Frame[]) => all.find((frame) => frame.method === 'notifications/subscriptions/acknowledged')?.params?.notifications
const updates = (all: Frame[]) => all.filter((frame) => frame.method === 'notifications/resources/updated').map((frame) => frame.params?.uri)
const listChanges = (all: Frame[]) => all.filter((frame) => frame.method === 'notifications/resources/list_changed')

async function opened(response: Response) {
  const stream = framesOf(response)
  await stream.until((all) => acknowledged(all) !== undefined)
  return stream
}

describe('listening to a project', () => {
  it('delivers resource_updated after a publish, through the real SDK', async () => {
    const handler = createAgentDoorHandler()
    const response = await listen(handler, outside, { resourceSubscriptions: ['workspace://project/p-1'], resourcesListChanged: true })
    const stream = await opened(response)
    publishProjectChanged('org_1', 'p-1')
    publishProjectChanged('org_1', 'p-9')
    publishProjectListChanged('org_1')
    const all = await stream.until((found) => listChanges(found).length > 0)
    stream.close()
    expect(acknowledged(all)).toEqual({ resourcesListChanged: true, resourceSubscriptions: ['workspace://project/p-1'] })
    expect(updates(all)).toEqual(['workspace://project/p-1'])
  })

  it('refuses to listen to a project the person may not read: the acknowledgement honors only what they can', async () => {
    const handler = createAgentDoorHandler()
    const response = await listen(handler, outside, { resourceSubscriptions: ['workspace://project/p-2', 'workspace://guide', 'workspace://project/../x'] })
    const stream = framesOf(response)
    expect(acknowledged(await stream.until((found) => found.length > 0))).toEqual({})
    stream.close()
  })

  it('does not deliver another organization’s change, even for the same project id', async () => {
    const handler = createAgentDoorHandler()
    const response = await listen(handler, otherOffice, { resourceSubscriptions: ['workspace://project/p-1'], resourcesListChanged: true })
    const stream = await opened(response)
    publishProjectChanged('org_1', 'p-1')
    publishProjectListChanged('org_1')
    publishProjectChanged(otherOffice.session.organizationId!, 'p-1')
    const all = await stream.until((found) => updates(found).length > 0)
    stream.close()
    expect(all.map((frame) => frame.method)).toEqual(['notifications/subscriptions/acknowledged', 'notifications/resources/updated'])
  })

  it('drops an event nobody stamped with an organization (the SDK’s own notify sugar)', async () => {
    const handler = createAgentDoorHandler()
    const response = await listen(handler, outside, { resourceSubscriptions: ['workspace://project/p-1'], resourcesListChanged: true })
    const stream = await opened(response)
    handler.bus.publish({ kind: 'resource_updated', uri: 'workspace://project/p-1' })
    publishProjectListChanged('org_1')
    const all = await stream.until((found) => listChanges(found).length > 0)
    stream.close()
    expect(updates(all)).toEqual([])
  })

  it('tells a person when their own inbox changes, and nobody else', async () => {
    const handler = createAgentDoorHandler()
    const mine = await listen(handler, outside, { resourceSubscriptions: ['workspace://inbox'] })
    const theirs = await listen(handler, { ...outside, session: { ...session, userId: 'user_9' } }, { resourceSubscriptions: ['workspace://inbox'], resourcesListChanged: true })
    const [person, other] = [await opened(mine), await opened(theirs)]
    await publishToUser('user_1', { kind: 'inbox.changed', pending: 1 })
    const me = await person.until((all) => updates(all).length > 0)
    publishProjectListChanged('org_1')
    const colleague = await other.until((all) => listChanges(all).length > 0)
    person.close()
    other.close()
    expect(acknowledged(me)).toEqual({ resourceSubscriptions: ['workspace://inbox'] })
    expect(updates(me)).toEqual(['workspace://inbox'])
    expect(updates(colleague)).toEqual([])
  })

  it('leaves no subscription behind when the client goes away', async () => {
    const before = hubStats()
    const response = await listen(createAgentDoorHandler(), outside, { resourceSubscriptions: ['workspace://inbox', 'workspace://project/p-1'] })
    const stream = await opened(response)
    expect(hubStats()).not.toEqual(before)
    stream.close()
    await vi.waitFor(() => expect(hubStats()).toEqual(before))
  })

  it('answers an error, not an empty acknowledgement, when the project could not be read', async () => {
    vi.mocked(discovery.readOperationBody).mockResolvedValue({ refusal: 'Failed on our side.', status: 503 })
    const response = await listen(createAgentDoorHandler(), outside, { resourceSubscriptions: ['workspace://project/p-1'] })
    expect(await response.json()).toMatchObject({ id: 7, error: { code: -32603 } })
  })

  it('holds one person to a number of open streams, and frees a place when one closes', async () => {
    const handler = createAgentDoorHandler()
    const inbox = () => listen(handler, outside, { resourceSubscriptions: ['workspace://inbox'] })
    const held = await Promise.all(Array.from({ length: STREAMS_PER_MEMBER }, inbox))
    expect((await inbox()).status).toBe(429)
    const colleague = await listen(handler, otherOffice, { resourceSubscriptions: ['workspace://inbox'] })
    expect(colleague.status).toBe(200)
    await held[0].body?.cancel()
    const again = await inbox()
    expect(again.status).toBe(200)
    await Promise.all([...held.slice(1), colleague, again].map(async (response) => response.body?.cancel()))
    expect(openStreamsOf(outside.session)).toBe(0)
  })

  it('honors nothing for the in-product agent’s own principal', async () => {
    const handler = createAgentDoorHandler()
    const response = await listen(handler, inProduct, { resourceSubscriptions: ['workspace://project/p-1', 'workspace://inbox'], resourcesListChanged: true })
    const stream = framesOf(response)
    expect(acknowledged(await stream.until((all) => all.length > 0))).toEqual({})
    stream.close()
  })
})

describe('listening to tasks and resources in one stream', () => {
  const task = (status: string) => ({ ended: status !== 'working', task: { taskId: 't-1', status, lastUpdatedAt: '2026-12-01T10:00:00.000Z' } }) as unknown as DoorTask
  const both = (uris: string[]) =>
    createAgentDoorHandler().fetch(
      modernRequest('subscriptions/listen', { notifications: { taskIds: ['t-1'], resourceSubscriptions: uris } }, undefined, { extensions: { [askCalls.TASKS_EXTENSION]: {} } }),
      { authInfo: authInfoFor(outside) },
    )

  it('grants both in one acknowledgement, and goes on telling of the inbox after the task ended', async () => {
    const before = hubStats()
    vi.spyOn(askCalls, 'readDoorTask').mockResolvedValue(task('completed'))
    const stream = framesOf(await both(['workspace://inbox', 'workspace://project/p-2']))
    await stream.until((all) => all.some((frame) => frame.method === 'notifications/tasks'))
    await publishToUser('user_1', { kind: 'inbox.changed', pending: 1 })
    const all = await stream.until((found) => updates(found).length > 0)
    expect(all.map((frame) => frame.method)).toEqual(['notifications/subscriptions/acknowledged', 'notifications/tasks', 'notifications/resources/updated'])
    expect(acknowledged(all)).toEqual({ taskIds: ['t-1'], resourceSubscriptions: ['workspace://inbox'] })
    stream.close()
    await vi.waitFor(() => expect(hubStats()).toEqual(before))
  })

  it('stays open for the task when no resource could be granted, and completes once, with it', async () => {
    vi.spyOn(pinnedSession, 'membershipNow').mockResolvedValue('member')
    vi.spyOn(askCalls, 'readDoorTask').mockResolvedValueOnce(task('working')).mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50))
      return task('completed')
    })
    const stream = framesOf(await both(['workspace://project/p-2']))
    const all = await stream.until((found) => found.some((frame) => 'result' in frame))
    expect(all.filter((frame) => frame.method === 'notifications/tasks')).toHaveLength(2)
    expect(all.filter((frame) => 'result' in frame)).toHaveLength(1)
    expect(all.at(-1)).toHaveProperty('result')
  })

  it('ends when the task can no longer be read, and leaves no subscription behind', async () => {
    const before = hubStats()
    vi.spyOn(askCalls, 'readDoorTask').mockResolvedValueOnce(task('working')).mockRejectedValue(new Error('database unavailable'))
    await (await both(['workspace://inbox'])).text()
    await vi.waitFor(() => expect(hubStats()).toEqual(before))
  })

  it('answers the error of a resource that could not be read', async () => {
    vi.spyOn(askCalls, 'readDoorTask').mockResolvedValue(task('working'))
    vi.mocked(discovery.readOperationBody).mockResolvedValue({ refusal: 'Failed on our side.', status: 503 })
    expect(await (await both(['workspace://project/p-1'])).json()).toMatchObject({ id: 7, error: { code: -32603 } })
  })
})

describe('a listen for tasks passes the same door as every other request', () => {
  const working = { ended: false, task: { taskId: 't-1', status: 'working', lastUpdatedAt: '2026-12-01T10:00:00.000Z' } } as unknown as DoorTask
  const completed = { ended: true, task: { ...working.task, status: 'completed' } } as unknown as DoorTask
  const declaresTasks = { extensions: { [askCalls.TASKS_EXTENSION]: {} } }

  interface Wire {
    headers?: Record<string, string | null>
    meta?: Record<string, unknown> | null
  }

  async function listenToTasks(notifications: Record<string, unknown>, { headers = {}, meta }: Wire = {}) {
    const wellFormed = modernRequest('subscriptions/listen', { notifications }, undefined, declaresTasks)
    const sent = new Headers(wellFormed.headers)
    for (const [name, value] of Object.entries(headers)) {
      if (value === null) sent.delete(name)
      else sent.set(name, value)
    }
    const body = (await wellFormed.json()) as { params: { _meta?: Record<string, unknown> } }
    if (meta === null) delete body.params._meta
    else body.params._meta = { ...body.params._meta, ...meta }
    return createAgentDoorHandler(() => undefined).fetch(new Request(wellFormed.url, { method: 'POST', headers: sent, body: JSON.stringify(body) }), {
      authInfo: authInfoFor(outside),
    })
  }

  const HEADER_MISMATCH = -32020
  const malformed: [string, Wire, number][] = [
    ['a version header that names another revision than the body', { headers: { 'mcp-protocol-version': '2025-11-25' } }, HEADER_MISMATCH],
    ['a body that names another revision than the version header', { meta: { [PROTOCOL_VERSION_META_KEY]: '2025-11-25' } }, HEADER_MISMATCH],
    ['no version header', { headers: { 'mcp-protocol-version': null } }, HEADER_MISMATCH],
    ['a method header that names another method', { headers: { 'mcp-method': 'tools/list' } }, HEADER_MISMATCH],
    ['no method header', { headers: { 'mcp-method': null } }, HEADER_MISMATCH],
    ['no protocol version in its _meta', { meta: { [PROTOCOL_VERSION_META_KEY]: undefined } }, ProtocolErrorCode.InvalidParams],
    ['no client capabilities in its _meta', { meta: { [CLIENT_CAPABILITIES_META_KEY]: undefined } }, ProtocolErrorCode.InvalidParams],
    ['no _meta', { meta: null }, ProtocolErrorCode.InvalidParams],
  ]

  for (const [what, wire, code] of malformed) {
    for (const beside of [{}, { resourceSubscriptions: ['workspace://inbox'] }]) {
      it(`answers HTTP 400 and ${code} to a listen for tasks ${'resourceSubscriptions' in beside ? 'and resources' : 'alone'} with ${what}, and reads no task`, async () => {
        const read = vi.spyOn(askCalls, 'readDoorTask').mockResolvedValue(completed)
        const before = { hub: hubStats(), streams: openStreamsOf(outside.session) }
        const response = await listenToTasks({ taskIds: ['t-1'], ...beside }, wire)
        expect(response.status).toBe(400)
        expect(await response.json()).toMatchObject({ jsonrpc: '2.0', id: 7, error: { code } })
        expect(read).not.toHaveBeenCalled()
        expect({ hub: hubStats(), streams: openStreamsOf(outside.session) }).toEqual(before)
      })
    }
  }

  it('closes with the result every other listen closes with: its subscription and the server’s identity', async () => {
    vi.spyOn(askCalls, 'readDoorTask').mockResolvedValue(completed)
    const closingOf = async (response: Response) => (await framesOf(response).until((all) => all.some((frame) => 'result' in frame))).at(-1)
    const ofTasks = await closingOf(await listenToTasks({ taskIds: ['t-1'] }))
    const ofResources = await closingOf(await listen(createAgentDoorHandler(), outside, { resourceSubscriptions: ['workspace://project/p-2'] }))
    expect(ofTasks).toEqual(ofResources)
    expect(ofTasks).toMatchObject({
      id: 7,
      result: { resultType: 'complete', _meta: { [SUBSCRIPTION_ID_META_KEY]: 7, [SERVER_INFO_META_KEY]: { name: expect.any(String), version: expect.any(String) } } },
    })
  })

  it('goes on with one task when another can no longer be read, and then ends without a result', async () => {
    vi.spyOn(pinnedSession, 'membershipNow').mockResolvedValue('member')
    vi.spyOn(askCalls, 'readDoorTask').mockImplementation(async (_ctx, taskId, waitSeconds) => {
      if (waitSeconds === 0) return { ...working, task: { ...working.task, taskId } }
      if (taskId === 't-gone') throw new ProtocolError(ProtocolErrorCode.InvalidParams, 'Unknown task')
      await new Promise((resolve) => setTimeout(resolve, 20))
      return { ...completed, task: { ...completed.task, taskId } }
    })
    const heard = await (await listenToTasks({ taskIds: ['t-gone', 't-1'] })).text()
    expect(heard).toContain('"status":"completed"')
    expect(heard).not.toContain('"result"')
  })

  it('leaves no subscription behind when the tasks are refused after the resources were granted', async () => {
    const before = { hub: hubStats(), streams: openStreamsOf(outside.session) }
    vi.spyOn(askCalls, 'readDoorTask').mockRejectedValue(new Error('database unavailable'))
    const undeclared = await listenToTasks({ taskIds: ['t-1'], resourceSubscriptions: ['workspace://inbox'] }, { meta: { [CLIENT_CAPABILITIES_META_KEY]: {} } })
    expect(undeclared.status).toBe(400)
    expect(await undeclared.json()).toMatchObject({ id: 7, error: { code: ProtocolErrorCode.MissingRequiredClientCapability } })
    const unread = await listenToTasks({ taskIds: ['t-1'], resourceSubscriptions: ['workspace://inbox'] })
    expect(await unread.json()).toMatchObject({ id: 7, error: { code: ProtocolErrorCode.InternalError } })
    await vi.waitFor(() => expect({ hub: hubStats(), streams: openStreamsOf(outside.session) }).toEqual(before))
  })
})

describe('capabilities', () => {
  async function capabilitiesOf(principal: AgentPrincipal, era: 'modern' | 'legacy') {
    const server = buildMcpServer(principal, era)
    return server.server.getCapabilities()
  }

  it('advertises resources.subscribe and listChanged only to a modern, outside client', async () => {
    expect((await capabilitiesOf(outside, 'modern')).resources).toEqual({ listChanged: true, subscribe: true })
    expect((await capabilitiesOf(outside, 'legacy')).resources).toEqual({ listChanged: false })
  })

  it('claims no list changes where the lists only change with a deploy', async () => {
    const caps = await capabilitiesOf(outside, 'modern')
    expect(caps.tools).toEqual({ listChanged: false })
    expect(caps.prompts).toEqual({ listChanged: false })
  })

  it('advertises no resources or prompts to the in-product agent', async () => {
    const caps = await capabilitiesOf(inProduct, 'modern')
    expect(caps.resources).toBeUndefined()
    expect(caps.prompts).toBeUndefined()
  })
})

describe('the bus over a shared transport (a fake Dragonfly)', () => {
  function broker() {
    const handlers = new Map<string, Set<(payload: string) => void>>()
    const transport: EventTransport = {
      async publish(channel, payload) {
        for (const handler of handlers.get(channel) ?? []) handler(payload)
      },
      async subscribe(channel, onMessage) {
        const set = handlers.get(channel) ?? new Set()
        set.add(onMessage)
        handlers.set(channel, set)
        return async () => void set.delete(onMessage)
      },
    }
    return { transport, handlers }
  }

  it('publishes to the shared channel and delivers what another pod published, once', async () => {
    const { transport, handlers } = broker()
    await __setHubTransportForTests(transport)
    const handler = createAgentDoorHandler()
    const response = await listen(handler, outside, { resourceSubscriptions: ['workspace://project/p-1'], resourcesListChanged: true })
    const stream = await opened(response)
    const [receive] = [...(handlers.get('rt:door:events') ?? [])]
    receive(JSON.stringify({ origin: 'another-pod', payload: { kind: 'resource_updated', organizationId: 'org_1', uri: 'workspace://project/p-1' } }))
    receive(JSON.stringify({ origin: 'another-pod', payload: { kind: 'resource_updated', organizationId: 'org_2', uri: 'workspace://project/p-1' } }))
    receive('not json')
    publishProjectChanged('org_1', 'p-1')
    publishProjectListChanged('org_1')
    const all = await stream.until((found) => listChanges(found).length > 0)
    stream.close()
    expect(updates(all)).toEqual(['workspace://project/p-1', 'workspace://project/p-1'])
  })
})
