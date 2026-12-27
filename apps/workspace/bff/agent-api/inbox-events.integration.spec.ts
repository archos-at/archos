/**
 * @vitest-environment node
 */
import { webcrypto } from 'node:crypto'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { EventsClientExtension } from '@modelcontextprotocol/client/ext/events'
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { REGISTRY_FLAG_SLUGS } from '@/lib/authz/feature-flags'
import type { AgentPrincipal } from './principal'

vi.mock('@/lib/auth/membership-roles', () => ({ resolveMembershipRoles: vi.fn(async () => null) }))
vi.mock('./telemetry', () => ({ recordOperationCalled: vi.fn(), recordOperationMissing: vi.fn() }))

const url = process.env.TEST_DATABASE_URL
const RUN = Date.now().toString(36)
const ORG = `org_events_${RUN}`
const OTHER_ORG = `org_events_other_${RUN}`
const ME = `user_events_${RUN}`
const COLLEAGUE = `${ME}_2`

describe('the inbox events suite is not silently skipped in CI', () => {
  it('has a database to run against', () => {
    if (!process.env.RLS_SUITE_REQUIRED) return
    expect(url, 'TEST_DATABASE_URL is unset while RLS_SUITE_REQUIRED is set').toBeTruthy()
  })
})

describe.skipIf(!url)('the official MCP client follows the inbox through the door, against Postgres', () => {
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let context: typeof import('@/lib/db/tenant-context')
  let door: typeof import('./mcp-server')
  const open: Client[] = []

  const principal = (userId: string, organizationId: string): AgentPrincipal => ({
    actor: 'external_agent',
    credential: 'person',
    clientId: 'c',
    scopes: [],
    session: {
      userId,
      email: `${userId}@example.test`,
      name: null,
      accessToken: '',
      organizationId,
      organizationMembershipId: `om_${userId}`,
      role: 'admin',
      permissions: [],
      featureFlags: [...REGISTRY_FLAG_SLUGS],
    },
  })

  const arrives = (resourceId: string, userId = ME, organizationId = ORG) =>
    context.withTenant({ organizationId, userId }, () =>
      db.execute(sql`
        insert into inbox_items (organization_id, recipient_user_id, type, resource_type, resource_id, group_key, actionable)
        values (${organizationId}, ${userId}, 'task_run.completed', 'task_run', ${resourceId}, ${`task_run.completed:${resourceId}`}, false)`),
    )

  async function connected(userId = ME, organizationId = ORG) {
    const replicas = [door.createAgentDoorHandler(), door.createAgentDoorHandler()]
    let turn = 0
    const authInfo = { token: '', clientId: 'c', scopes: [], extra: { principal: principal(userId, organizationId) } }
    const events = new EventsClientExtension({ pollIntervalFloorMs: 1 })
    const client = new Client({ name: 'spec', version: '1' }, { versionNegotiation: { mode: 'auto' }, extensions: [events] })
    await client.connect(
      new StreamableHTTPClientTransport(new URL('https://app.example.test/api/mcp'), {
        fetch: async (input, init) => replicas[turn++ % replicas.length]!.fetch(new Request(input, init), { authInfo }),
      }),
    )
    open.push(client)
    return events
  }

  async function heard(events: EventsClientExtension, cursor: string | null, count: number) {
    const subscription = await events.subscribe<{ resourceId: string }>({ name: 'inbox.item', cursor })
    const got: string[] = []
    if (count > 0) {
      const events = subscription[Symbol.asyncIterator]()
      while (got.length < count) got.push((await events.next()).value.data.resourceId)
      void events.next()
    } else await vi.waitFor(() => expect(subscription.cursor).not.toBeNull())
    const at = subscription.cursor
    await subscription.cancel()
    return { got, at }
  }

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true })
    context = await import('@/lib/db/tenant-context')
    db = (await import('@/lib/db')).getDb()
    door = await import('./mcp-server')
    await arrives('before')
  })

  afterAll(async () => {
    await Promise.all(open.map((client) => client.close()))
    await context.withPlatformAccess('inbox events spec cleanup', () =>
      db.execute(sql`delete from inbox_items where organization_id in (${ORG}, ${OTHER_ORG})`),
    )
    vi.unstubAllEnvs()
  })

  it('announces the event and hears what came while it was away, oldest first, and only the person’s own', async () => {
    const events = await connected()
    expect(events.supported).toBe(true)
    expect((await events.list()).events.map((event) => event.name)).toEqual(['inbox.item'])

    const { at } = await heard(events, null, 0)
    await arrives('first')
    await arrives('a colleague’s', COLLEAGUE)
    await arrives('another office’s', ME, OTHER_ORG)
    await arrives('second')

    const back = await connected()
    const missed = await heard(back, at, 2)
    expect(missed.got).toEqual(['first', 'second'])

    await arrives('third')
    expect((await heard(back, missed.at, 1)).got).toEqual(['third'])
  })

  it('answers a colleague from the same cursor with the colleague’s inbox alone, never the person’s', async () => {
    const { at } = await heard(await connected(), null, 0)
    await arrives('mine')
    await arrives('theirs', COLLEAGUE)
    expect((await heard(await connected(COLLEAGUE), at, 2)).got).toEqual(['a colleague’s', 'theirs'])
  })
})
