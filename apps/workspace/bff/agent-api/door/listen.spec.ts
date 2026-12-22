/**
 * @vitest-environment node
 */
import { webcrypto } from 'node:crypto'
import {
  CLIENT_CAPABILITIES_META_KEY,
  CLIENT_INFO_META_KEY,
  PROTOCOL_VERSION_META_KEY,
  type AuthInfo,
} from '@modelcontextprotocol/server'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { EventTransport } from '@/lib/events/bus'
import { __setHubTransportForTests } from '@/lib/realtime/hub'
import { publishProjectChanged, publishProjectListChanged } from '@/lib/realtime/door-events'
import * as discovery from '../discovery'
import { buildMcpServer, createAgentDoorHandler } from '../mcp-server'
import type { AgentPrincipal } from '../principal'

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
    return READABLE.has(id) ? { body: { project: { id } } } : { refusal: 'project-get was refused (HTTP 403).' }
  })
})

afterEach(() => {
  vi.restoreAllMocks()
})

const authInfoFor = (principal: AgentPrincipal): AuthInfo => ({ token: '', clientId: 'c', scopes: [], extra: { principal } })

function modernRequest(method: string, params: Record<string, unknown>, signal?: AbortSignal): Request {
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
          [CLIENT_CAPABILITIES_META_KEY]: {},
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

  it('honors nothing for the in-product agent’s own principal', async () => {
    const handler = createAgentDoorHandler()
    const response = await listen(handler, inProduct, { resourceSubscriptions: ['workspace://project/p-1'], resourcesListChanged: true })
    const stream = framesOf(response)
    expect(acknowledged(await stream.until((all) => all.length > 0))).toEqual({})
    stream.close()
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
