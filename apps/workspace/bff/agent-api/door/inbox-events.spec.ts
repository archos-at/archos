/**
 * @vitest-environment node
 */
import { webcrypto } from 'node:crypto'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { REGISTRY_FLAG_SLUGS } from '@/lib/authz/feature-flags'
import { AGENT_KIND } from '@/lib/agent-kind'
import * as discovery from '../discovery'
import { createAgentDoorHandler } from '../mcp-server'
import type { AgentPrincipal } from '../principal'
import { INBOX_EVENT } from './inbox-events'

const session = {
  userId: 'user_1',
  email: 'a@example.test',
  name: null,
  accessToken: '',
  organizationId: 'org_1',
  organizationMembershipId: 'om_1',
  role: 'admin' as const,
  permissions: [],
  featureFlags: [...REGISTRY_FLAG_SLUGS],
}
const outside: AgentPrincipal = { actor: 'external_agent', credential: 'person', clientId: 'c', scopes: [], session }
const inProduct: AgentPrincipal = { actor: AGENT_KIND, credential: 'turn', clientId: null, scopes: [], session }

const EVENTS = { extensions: { 'io.modelcontextprotocol/events': {} } }
const START = Date.parse('2026-12-22T08:00:00.000Z')

interface Poll {
  events: { eventId: string; timestamp: string; data: Record<string, unknown> }[]
  cursor: string
  hasMore?: boolean
  truncated?: boolean
  nextPollMs?: number
}

async function rpc(method: string, params: Record<string, unknown> = {}, principal = outside) {
  const response = await createAgentDoorHandler(() => undefined).fetch(
    new Request('https://app.example.test/api/mcp', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        'mcp-protocol-version': '2026-07-28',
        'mcp-method': method,
        ...(typeof params.name === 'string' ? { 'mcp-name': params.name } : {}),
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method,
        params: {
          ...params,
          _meta: {
            'io.modelcontextprotocol/protocolVersion': '2026-07-28',
            'io.modelcontextprotocol/clientCapabilities': EVENTS,
            'io.modelcontextprotocol/clientInfo': { name: 'spec', version: '1' },
          },
        },
      }),
    }),
    { authInfo: { token: '', clientId: 'c', scopes: [], extra: { principal } } },
  )
  const raw = await response.text()
  const data = raw.split('\n').find((line) => line.startsWith('data:'))
  return JSON.parse(data ? data.slice(5) : raw) as { result?: Record<string, unknown>; error?: { code: number; message: string } }
}

const poll = async (cursor: string | null, more: Record<string, unknown> = {}): Promise<Poll> => {
  const { result, error } = await rpc('events/poll', { name: INBOX_EVENT, arguments: {}, cursor, ...more })
  expect(error).toBeUndefined()
  return result as unknown as Poll
}

let inbox: { id: string; updatedAt: string }[] = []

const put = (id: string, afterMs: number) => {
  inbox = [{ id, updatedAt: new Date(START + afterMs).toISOString() }, ...inbox.filter((item) => item.id !== id)]
  inbox.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

const names = (answer: Poll) => answer.events.map((event) => event.data.itemId)

beforeAll(() => {
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true })
})

beforeEach(() => {
  inbox = []
  vi.stubEnv('REQUIRE_AUTH', 'true')
  vi.spyOn(discovery, 'readOperationBody').mockImplementation(async (_ctx, name, input) => {
    expect(name).toBe('inbox-get')
    const { limit, cursor } = input.query as { limit: number; cursor?: string }
    const from = Number(cursor ?? 0)
    const items = inbox.slice(from, from + limit).map((item) => ({
      ...item,
      type: 'mention',
      state: 'open',
      actionable: true,
      resourceType: 'document',
      resourceId: 'doc_1',
      subject: 'Einreichplan',
      actorName: 'Eva',
      href: '/d/doc_1',
    }))
    return { body: { items, nextCursor: from + limit < inbox.length ? String(from + limit) : null } }
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

describe('the person’s inbox as MCP events, through the real SDK', () => {
  it('is announced to a client outside, not to the agent in the product', async () => {
    const extensions = async (who: AgentPrincipal) =>
      ((await rpc('server/discover', {}, who)).result as { capabilities: { extensions?: object } }).capabilities.extensions ?? {}
    expect(await extensions(outside)).toHaveProperty(['io.modelcontextprotocol/events'])
    expect(await extensions(inProduct)).not.toHaveProperty(['io.modelcontextprotocol/events'])

    const { result } = await rpc('events/list')
    expect(result?.events).toMatchObject([{ name: INBOX_EVENT, delivery: ['poll'] }])
  })

  it('starts from now, then answers each new item once, oldest first, also from another replica', async () => {
    put('old', 0)
    const first = await poll(null)
    expect(first.events).toEqual([])

    put('a', 60_000)
    put('b', 61_000)
    const second = await poll(first.cursor)
    expect(names(second)).toEqual(['a', 'b'])
    expect(second.events[0].data).toMatchObject({ subject: 'Einreichplan', waitsOnPerson: true, href: '/d/doc_1' })
    expect((await poll(second.cursor)).events).toEqual([])
  })

  it('answers an item again when it changed, under another event id', async () => {
    put('a', 0)
    const start = await poll(null)
    put('a', 60_000)
    const changed = await poll(start.cursor)
    put('a', 120_000)
    const again = await poll(changed.cursor)
    expect([names(changed), names(again)]).toEqual([['a'], ['a']])
    expect(again.events[0].eventId).not.toBe(changed.events[0].eventId)
  })

  it('still finds an item that was saved a moment before one already answered', async () => {
    put('old', 0)
    const start = await poll(null)
    put('b', 60_000)
    const second = await poll(start.cursor)
    put('late', 59_000)
    expect(names(await poll(second.cursor))).toEqual(['late'])
  })

  it('hands out a long list in parts and loses none', async () => {
    const start = await poll(null)
    for (let n = 0; n < 7; n++) put(`i${n}`, 1000 * n)
    const got: unknown[] = []
    let { cursor } = start
    for (let more = true; more; ) {
      const part = await poll(cursor, { maxEvents: 3 })
      got.push(...names(part))
      cursor = part.cursor
      more = part.hasMore === true
    }
    expect(got).toEqual(['i0', 'i1', 'i2', 'i3', 'i4', 'i5', 'i6'])
  })

  it('says so when more arrived than it looks back for', async () => {
    const start = await poll(null)
    for (let n = 0; n < 230; n++) put(`i${n}`, 10_000 * n)
    expect((await poll(start.cursor)).truncated).toBe(true)
  })

  it('refuses a cursor it never gave', async () => {
    const { error } = await rpc('events/poll', { name: INBOX_EVENT, arguments: {}, cursor: 'nonsense' })
    expect(error?.code).toBe(-32602)
  })
})
