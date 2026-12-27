/**
 * @vitest-environment node
 *
 *   bash scripts/rls-test-db.sh --only bff/connectors/chat-use.integration.spec.ts
 */
import { randomUUID } from 'node:crypto'
import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { ConversationNotCreatedError, NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { FeatureDisabledError } from '@/lib/authz/feature-disabled-error'
import { FEATURE_FLAGS } from '@/lib/authz/feature-flags'

const url = process.env.TEST_DATABASE_URL

const STAMP = Date.now()
const ORG = `org_connector_chat_${STAMP}`
const OTHER_ORG = `org_connector_chat_other_${STAMP}`
const sessionOf = (userId: string, organizationId = ORG, featureFlags: string[] = [FEATURE_FLAGS.connectors]) =>
  ({
    userId: `${userId}_${STAMP}`,
    email: `${userId}@office.example`,
    organizationId,
    role: 'member',
    permissions: [],
    featureFlags,
  }) as unknown as AuthorizedSession
const OWNER = sessionOf('user_owner')
const COLLEAGUE = sessionOf('user_colleague')
const OUTSIDER = sessionOf('user_outsider', OTHER_ORG)

describe('the connector chat suite is not silently skipped in CI', () => {
  it('has a database to run against', () => {
    if (!process.env.RLS_SUITE_REQUIRED) return
    expect(url, 'TEST_DATABASE_URL is unset while RLS_SUITE_REQUIRED is set').toBeTruthy()
  })
})

describe.skipIf(!url)('connectors in a chat against Postgres', () => {
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let context: typeof import('@/lib/db/tenant-context')
  let chatUse: typeof import('./chat-use')
  let schema: typeof import('@/lib/db/schema/connectors')
  let conversations: typeof import('@/lib/db/schema/conversations').conversations
  let ownConnector: string
  let officeConnector: string
  let colleaguesConnector: string

  const as = <T>(session: AuthorizedSession, run: () => PromiseLike<T>) =>
    context.withTenant({ organizationId: session.organizationId, userId: session.userId }, run)
  const useOf = (session: AuthorizedSession, conversationId: string) => ({
    organizationId: session.organizationId,
    userId: session.userId,
    conversationId,
  })
  const chat = async (values: Partial<typeof conversations.$inferInsert> = {}) => {
    const id = `s_connector_${randomUUID()}`
    await as(OWNER, () =>
      db.insert(conversations).values({
        id,
        organizationId: ORG,
        createdBy: OWNER.userId,
        visibility: 'private',
        startedInPersonal: !values.projectId,
        ...values,
      }),
    )
    return id
  }
  const connector = async (session: AuthorizedSession, name: string, ownerUserId: string | null) => {
    const [row] = await as(session, () =>
      db
        .insert(schema.connectors)
        .values({
          organizationId: session.organizationId,
          ownerUserId,
          name,
          url: `https://${name.toLowerCase()}.example/mcp`,
          signIn: 'automatic',
          confirmedBy: session.userId,
        })
        .returning({ id: schema.connectors.id }),
    )
    return row.id
  }
  const usedAt = (conversationId: string) =>
    as(OWNER, () =>
      db.select({ at: conversations.connectorsUsedAt }).from(conversations).where(eq(conversations.id, conversationId)),
    ).then(([row]) => row?.at ?? null)
  const switches = (session: AuthorizedSession) => as(session, () => db.select().from(schema.connectorChatSwitches))
  const onIn = async (session: AuthorizedSession, conversationId: string) =>
    Object.fromEntries(
      (await as(session, () => chatUse.connectorsInChat(session, conversationId))).connectors.map(({ name, on }) => [name, on]),
    )

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    vi.stubEnv('REQUIRE_AUTH', 'true')
    context = await import('@/lib/db/tenant-context')
    db = (await import('@/lib/db')).getDb()
    chatUse = await import('./chat-use')
    schema = await import('@/lib/db/schema/connectors')
    conversations = (await import('@/lib/db/schema/conversations')).conversations
    ownConnector = await connector(OWNER, 'Own', OWNER.userId)
    officeConnector = await connector(OWNER, 'Office', null)
    colleaguesConnector = await connector(COLLEAGUE, 'Colleague', COLLEAGUE.userId)
    await connector(OUTSIDER, 'Elsewhere', null)
  })

  afterAll(async () => {
    if (!db) return
    await context.withPlatformAccess('test teardown', async () => {
      await db.execute(sql`delete from connectors where organization_id in (${ORG}, ${OTHER_ORG})`)
      await db.execute(sql`delete from conversations where organization_id in (${ORG}, ${OTHER_ORG})`)
    })
    await (await import('@/lib/db')).closeDb()
  })

  describe('admitConnectorUse', () => {
    it('admits a chat only the person reads and marks it once', async () => {
      const id = await chat()
      expect(await usedAt(id)).toBeNull()

      expect(await as(OWNER, () => chatUse.admitConnectorUse(useOf(OWNER, id)))).toBe(true)
      const first = await usedAt(id)
      expect(first).not.toBeNull()

      expect(await as(OWNER, () => chatUse.admitConnectorUse(useOf(OWNER, id)))).toBe(true)
      expect(await usedAt(id)).toEqual(first)
    })

    it('refuses a chat others read, someone else’s chat, and one that has no row yet, and marks nothing', async () => {
      const shared = await chat({ visibility: 'organization' })
      const owners = await chat()

      expect(await as(OWNER, () => chatUse.admitConnectorUse(useOf(OWNER, shared)))).toBe(false)
      expect(await as(COLLEAGUE, () => chatUse.admitConnectorUse(useOf(COLLEAGUE, owners)))).toBe(false)
      expect(await as(OWNER, () => chatUse.admitConnectorUse(useOf(OWNER, `s_connector_${randomUUID()}`)))).toBe(false)
      expect(await usedAt(shared)).toBeNull()
      expect(await usedAt(owners)).toBeNull()
    })
  })

  describe('the switch', () => {
    it('lists the person’s own connectors and the office’s, all on, and turns one off for that chat alone', async () => {
      const [here, elsewhere] = [await chat(), await chat()]
      expect(await onIn(OWNER, here)).toEqual({ Own: true, Office: true })

      const off = () => as(OWNER, () => chatUse.switchConnectorInChat(OWNER, here, { connectorId: officeConnector, on: false }))
      await off()
      await off()
      expect(await onIn(OWNER, here)).toEqual({ Own: true, Office: false })
      expect(await onIn(OWNER, elsewhere)).toEqual({ Own: true, Office: true })
      expect(await as(OWNER, () => chatUse.connectorsSwitchedOff(useOf(OWNER, here)))).toEqual(new Set([officeConnector]))

      const on = () => as(OWNER, () => chatUse.switchConnectorInChat(OWNER, here, { connectorId: officeConnector, on: true }))
      await on()
      await on()
      expect(await onIn(OWNER, here)).toEqual({ Own: true, Office: true })
    })

    it('knows no connector of a colleague, and opens nobody else’s chat', async () => {
      const id = await chat()
      await expect(
        as(OWNER, () => chatUse.switchConnectorInChat(OWNER, id, { connectorId: colleaguesConnector, on: false })),
      ).rejects.toBeInstanceOf(NotFoundError)
      await expect(
        as(COLLEAGUE, () => chatUse.switchConnectorInChat(COLLEAGUE, id, { connectorId: officeConnector, on: false })),
      ).rejects.toBeInstanceOf(NotFoundError)
    })

    it('shows a chat the server does not know yet with every connector on, and refuses to switch in it', async () => {
      const id = `s_connector_${randomUUID()}`
      expect(await onIn(OWNER, id)).toEqual({ Own: true, Office: true })
      await expect(
        as(OWNER, () => chatUse.switchConnectorInChat(OWNER, id, { connectorId: ownConnector, on: false })),
      ).rejects.toBeInstanceOf(ConversationNotCreatedError)
    })

    it('is closed while the feature is off', async () => {
      const closed = { ...OWNER, featureFlags: [] } as AuthorizedSession
      await expect(as(OWNER, () => chatUse.connectorsInChat(closed, 's_any'))).rejects.toBeInstanceOf(FeatureDisabledError)
    })
  })

  it('shows a person’s switches to nobody else, with no WHERE on the user', async () => {
    const id = await chat({ visibility: 'organization' })
    await as(OWNER, () => chatUse.switchConnectorInChat(OWNER, id, { connectorId: ownConnector, on: false }))

    expect((await switches(OWNER)).some((row) => row.conversationId === id)).toBe(true)
    expect(await switches(COLLEAGUE)).toEqual([])
    expect(await switches(OUTSIDER)).toEqual([])
    await as(COLLEAGUE, () => db.delete(schema.connectorChatSwitches))
    expect((await switches(OWNER)).some((row) => row.conversationId === id)).toBe(true)
    await expect(
      as(COLLEAGUE, () =>
        db.insert(schema.connectorChatSwitches).values({ ...useOf(OWNER, id), connectorId: officeConnector }),
      ),
    ).rejects.toThrow()
  })
})
