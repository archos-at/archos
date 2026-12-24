/**
 * @vitest-environment node
 */
import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'
import { SERVICE_URL, json, outsideService, type OutsideService } from './outside-service.fixtures'
import { connectorCallbackQuery } from './wire'

const recordAuditEvent = vi.fn(async (_event: { action: string; metadata?: Record<string, unknown> }) => undefined)
vi.mock('@/lib/audit/service', async (original) => ({
  ...(await original<typeof import('@/lib/audit/service')>()),
  recordAuditEvent,
  recordAuditEventAfterCommit: () => undefined,
}))

let service: OutsideService = outsideService()
vi.mock('./outbound', () => ({ openOutbound: () => ({ fetch: service.fetch, close: async () => undefined }) }))

const url = process.env.TEST_DATABASE_URL
const STAMP = Date.now()
const ORG = `org_connectors_${STAMP}`
const ASKER = `user_asker_${STAMP}`
const COLLEAGUE = `user_colleague_${STAMP}`
const REQUEST = new Request('https://app.example/api/connectors')

const sessionOf = (userId: string, permissions: string[] = []): AuthorizedSession => ({
  userId,
  email: `${userId}@office.example`,
  name: null,
  accessToken: '',
  organizationId: ORG,
  organizationMembershipId: `om_${userId}`,
  role: 'member',
  permissions,
  featureFlags: ['connectors'],
})

const asker = sessionOf(ASKER)
const colleague = sessionOf(COLLEAGUE)
const admin = sessionOf(`user_admin_${STAMP}`, ['org:settings:manage'])

describe('the connector suite is not silently skipped in CI', () => {
  it('has a database to run against', () => {
    if (!process.env.RLS_SUITE_REQUIRED) return
    expect(url, 'TEST_DATABASE_URL is unset, so nothing verified that a sign-in belongs to one person. Check `task db:test:rls`.').toBeTruthy()
  })
})

describe.skipIf(!url)('connectors against live Postgres', () => {
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let connectors: typeof import('./service') & typeof import('./signing-in') & typeof import('./calls')
  let runAsActingSession: typeof import('@/lib/agent-api/acting-session').runAsActingSession
  let saveMemberConnectorsAllowed: typeof import('@/lib/organizations/member-connectors').saveMemberConnectorsAllowed
  let chats = 0

  const as = <T>(session: AuthorizedSession, run: () => Promise<T>): Promise<T> =>
    withTenant({ organizationId: ORG, userId: session.userId }, run)

  const add = (session: AuthorizedSession, more: Partial<Parameters<typeof connectors.addConnector>[1]> = {}) =>
    as(session, () =>
      connectors.addConnector(session, { name: 'Files', url: SERVICE_URL, responsibilityConfirmed: true, ...more }, REQUEST),
    )

  const begin = (session: AuthorizedSession, id: string, key?: string) =>
    as(session, () => connectors.beginConnectorSignIn(session, id, key ? { key } : {}, REQUEST))

  async function signIn(session: AuthorizedSession, id: string) {
    const { needs, signInUrl } = await begin(session, id)
    expect(needs).toBe('browser')
    const outcome = await as(session, () => connectors.finishConnectorSignIn(session, service.approve(signInUrl ?? ''), REQUEST))
    expect(outcome).toEqual({ connectorId: id, problem: null })
  }

  const comeBack = (session: AuthorizedSession, answer: Record<string, string>) =>
    as(session, () => connectors.finishConnectorSignIn(session, connectorCallbackQuery.parse(answer), REQUEST))

  async function chatOf(session: AuthorizedSession): Promise<string> {
    chats += 1
    const id = `chat-${STAMP}-${chats}`
    await as(session, () => db.execute(sql`insert into conversations (id, organization_id, created_by, title, started_in_personal) values (${id}, ${ORG}, ${session.userId}, 'Chat', true)`))
    return id
  }

  const inChat = <T>(session: AuthorizedSession, conversationId: string, run: () => Promise<T>, kind: 'chat' | 'run' = 'chat'): Promise<T> =>
    as(session, () =>
      runAsActingSession(session, run, 'agent', { turn: { conversationId, answerMessageId: null, focus: null, kind } }),
    )

  const call = (session: AuthorizedSession, conversationId: string, id: string, tool: string, given: Record<string, unknown>) =>
    inChat(session, conversationId, () => connectors.callConnectorTool(session, id, { tool, arguments: given }, REQUEST))

  const allow = (id: string, tool: string) =>
    as(asker, () => connectors.changeToolSetting(asker, id, { tools: [tool], setting: 'allow' }, REQUEST))

  const markOf = async (conversationId: string) => {
    const [row] = await as(asker, () => db.execute(sql`select connectors_used_at from conversations where id = ${conversationId}`))
    return row?.connectors_used_at ?? null
  }

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    vi.stubEnv('REQUIRE_AUTH', 'true')
    vi.stubEnv('BYOK_SECRET_BACKEND', 'local')
    vi.stubEnv('BYOK_LOCAL_KEK', Buffer.alloc(32, 7).toString('base64'))
    vi.stubEnv('WORKOS_REDIRECT_URI', 'https://app.example/callback')
    withTenant = (await import('@/lib/db/tenant-context')).withTenant
    db = (await import('@/lib/db')).getDb()
    connectors = { ...(await import('./service')), ...(await import('./signing-in')), ...(await import('./calls')) }
    runAsActingSession = (await import('@/lib/agent-api/acting-session')).runAsActingSession
    saveMemberConnectorsAllowed = (await import('@/lib/organizations/member-connectors')).saveMemberConnectorsAllowed
    await as(admin, () =>
      db.execute(sql`insert into organizations (workos_organization_id, display_name) values (${ORG}, 'Office') on conflict do nothing`),
    )
  })

  beforeEach(async () => {
    service = outsideService()
    recordAuditEvent.mockClear()
    for (const session of [asker, colleague, admin]) await as(session, () => db.execute(sql`delete from connectors`))
  })

  afterAll(() => vi.unstubAllEnvs())

  it('lets a person add one, sign in and see its tools with the starting settings', async () => {
    const added = await add(asker)
    expect(added).toMatchObject({ forOffice: false, status: 'signed_out', mayRemove: true, paused: false, tools: [] })
    await signIn(asker, added.id)
    const view = await as(asker, () => connectors.getConnector(asker, added.id))
    expect(view.status).toBe('signed_in')
    expect(view.tools.map(({ name, group, setting }) => [name, group, setting])).toEqual([
      ['search_files', 'read', 'allow'],
      ['share_file', 'write', 'approval'],
      ['delete_file', 'write', 'approval'],
      ['fails', 'read', 'allow'],
    ])
  })

  it('stores the sign-in as ciphertext and audits no secret', async () => {
    const { id } = await add(asker)
    await signIn(asker, id)
    const [row] = await as(asker, () => db.execute(sql`select sealed_sign_in, sealed_pending from connector_accounts`))
    expect(String(row.sealed_sign_in)).toMatch(/^local:/)
    expect(String(row.sealed_sign_in)).not.toContain('access-')
    expect(row.sealed_pending).toBeNull()
    expect(recordAuditEvent.mock.calls.map(([event]) => event.action)).toEqual(['connector.added', 'connector.signed_in'])
    expect(JSON.stringify(recordAuditEvent.mock.calls)).not.toMatch(/access-|renew-/)
  })

  it('shows a personal connector to nobody else, in the query and in the table', async () => {
    const { id } = await add(asker)
    await signIn(asker, id)
    expect((await as(colleague, () => connectors.listConnectors(colleague))).connectors).toEqual([])
    await expect(as(colleague, () => connectors.getConnector(colleague, id))).rejects.toMatchObject({ status: 404 })
    expect([...(await as(colleague, () => db.execute(sql`select id from connectors`)))]).toEqual([])
    expect([...(await as(colleague, () => db.execute(sql`select user_id from connector_accounts`)))]).toEqual([])
  })

  it('finishes a sign-in only for the person who started it, once, and tells a repeated return the same', async () => {
    const { id } = await add(asker)
    const { signInUrl } = await begin(asker, id)
    const answer = service.approve(signInUrl ?? '')
    const finish = (session: AuthorizedSession) => as(session, () => connectors.finishConnectorSignIn(session, answer, REQUEST))
    expect(await finish(colleague)).toEqual({ connectorId: null, problem: 'lapsed' })
    expect(await Promise.all([finish(asker), finish(asker)])).toEqual([
      { connectorId: id, problem: null },
      { connectorId: id, problem: null },
    ])
    expect(await finish(asker)).toEqual({ connectorId: id, problem: null })
    expect(service.requests.filter((request) => request.includes('/token'))).toHaveLength(1)
    await as(asker, () => connectors.signOutOfConnector(asker, id, REQUEST))
    expect(await finish(asker)).toEqual({ connectorId: null, problem: 'lapsed' })
  })

  it('tells both returns that the service refused', async () => {
    const { id } = await add(asker)
    const { signInUrl } = await begin(asker, id)
    const answer = { ...service.approve(signInUrl ?? ''), code: 'invented' }
    const finish = () => as(asker, () => connectors.finishConnectorSignIn(asker, answer, REQUEST))
    const outcomes = await Promise.all([finish(), finish()])
    expect(outcomes.map(({ problem }) => problem)).not.toContain(null)
    expect(outcomes).toContainEqual({ connectorId: id, problem: 'failed' })
  })

  it('keeps the sign-in that works when a new one is started and declined', async () => {
    const { id } = await add(asker)
    await signIn(asker, id)
    const { signInUrl } = await begin(asker, id)
    const { state } = service.approve(signInUrl ?? '')
    expect(await as(asker, () => connectors.finishConnectorSignIn(asker, { state }, REQUEST))).toEqual({ connectorId: id, problem: 'declined' })
    expect((await call(asker, await chatOf(asker), id, 'search_files', { query: 'x' })).text).toBe('Einreichplan.pdf')
  })

  it('still takes a yes after a no, and tells a repeated no the same', async () => {
    const { id } = await add(asker)
    const { signInUrl } = await begin(asker, id)
    const yes = service.approve(signInUrl ?? '')
    const no = { state: yes.state, error: 'access_denied', iss: yes.iss }
    expect(await comeBack(asker, no)).toEqual({ connectorId: id, problem: 'declined' })
    expect(await comeBack(asker, no)).toEqual({ connectorId: id, problem: 'declined' })
    expect(await comeBack(colleague, no)).toEqual({ connectorId: null, problem: 'lapsed' })
    expect(await comeBack(asker, yes)).toEqual({ connectorId: id, problem: null })
  })

  it('does not blame the person for an error of the service, and logs its code only', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { id } = await add(asker)
    const { signInUrl } = await begin(asker, id)
    const { state } = service.approve(signInUrl ?? '')
    const answer = { state, error: 'server_error', error_description: 'asker@office.example is unknown' }
    expect(await comeBack(asker, answer)).toEqual({ connectorId: id, problem: 'failed' })
    expect(warn.mock.calls).toEqual([['[connectors] service.example ended a sign-in: server_error']])
    warn.mockRestore()
  })

  it.each([
    ['signs out', () => connectors.signOutOfConnector],
    ['removes the connector', () => connectors.removeConnector],
  ])('keeps no sign-in that arrives after the person %s, and gives it back to the service', async (_what, ending) => {
    const { id } = await add(asker)
    const { signInUrl } = await begin(asker, id)
    service.during('authorization_code', () => as(asker, async () => void (await ending()(asker, id, REQUEST))))
    expect(await comeBack(asker, service.approve(signInUrl ?? ''))).toEqual({ connectorId: id, problem: 'failed' })
    expect(service.revoked).toHaveLength(1)
    const [account] = await as(asker, () => db.execute(sql`select status, sealed_sign_in from connector_accounts`))
    expect(account ?? { status: 'signed_out', sealed_sign_in: null }).toEqual({ status: 'signed_out', sealed_sign_in: null })
  })

  it('says that a service has no sign-in page and wants a key, for a person and for the office', async () => {
    service = outsideService({ signIn: false, key: 'secret-key' })
    for (const { id } of [await add(asker), await add(admin, { forOffice: true })]) {
      expect(await begin(asker, id)).toMatchObject({ needs: 'key', signInUrl: null, connector: { status: 'signed_out' } })
    }
  })

  it('says that the sign-in page names itself differently, before the person goes there and after', async () => {
    const { id } = await add(asker)
    const { signInUrl } = await begin(asker, id)
    const answer = { ...service.approve(signInUrl ?? ''), iss: 'https://other.example' }
    expect(await comeBack(asker, answer)).toEqual({ connectorId: id, problem: 'issuer-mismatch' })
    service.describeSignInDifferently({ issuer: 'https://other.example' })
    await expect(begin(asker, id)).rejects.toMatchObject({ details: { reason: 'connector-issuer-mismatch' } })
  })

  it('says that the service refused the registered app', async () => {
    const { id } = await add(asker, { clientId: 'office-app', clientSecret: 'mistyped' })
    const { signInUrl } = await begin(asker, id)
    service.answerFromNowOn('/token', () => json({ error: 'invalid_client' }, 401))
    expect(await comeBack(asker, service.approve(signInUrl ?? ''))).toEqual({ connectorId: id, problem: 'app-refused' })
  })

  it('takes a key the service answers with 403 for a refused one', async () => {
    service = outsideService({ signIn: false, key: 'secret-key' })
    const { id } = await add(asker, { signIn: 'key' })
    service.answerFromNowOn('/mcp', () => json({ error: 'forbidden' }, 403))
    await expect(begin(asker, id, 'wrong')).rejects.toMatchObject({ code: 'CONNECTOR_SIGNED_OUT' })
  })

  it('takes a key where the service wants one', async () => {
    service = outsideService({ signIn: false, key: 'secret-key' })
    const { id } = await add(asker, { signIn: 'key' })
    await expect(begin(asker, id)).rejects.toMatchObject({ status: 400 })
    await expect(begin(asker, id, 'wrong')).rejects.toMatchObject({ code: 'CONNECTOR_SIGNED_OUT' })
    expect(await begin(asker, id, 'secret-key')).toMatchObject({ needs: 'none', connector: { status: 'signed_in' } })
    await expect(begin(asker, id, 'mistyped')).rejects.toMatchObject({ code: 'CONNECTOR_SIGNED_OUT' })
    expect((await as(asker, () => connectors.getConnector(asker, id))).status).toBe('signed_in')
  })

  it('needs no sign-in where the service is open', async () => {
    service = outsideService({ signIn: false })
    const { id } = await add(asker)
    expect(await begin(asker, id)).toMatchObject({ needs: 'none', connector: { status: 'signed_in' } })
  })

  it('offers an office connector to everybody, each with their own sign-in and settings', async () => {
    await expect(add(asker, { forOffice: true })).rejects.toMatchObject({ status: 403 })
    const { id } = await add(admin, { forOffice: true })
    await signIn(asker, id)
    const seen = await as(colleague, () => connectors.getConnector(colleague, id))
    expect(seen).toMatchObject({ forOffice: true, status: 'signed_out', mayRemove: false, tools: [] })
    await expect(as(colleague, () => connectors.removeConnector(colleague, id, REQUEST))).rejects.toMatchObject({ status: 403 })
    await as(admin, () => connectors.removeConnector(admin, id, REQUEST))
    expect([...(await as(asker, () => db.execute(sql`select user_id from connector_accounts`)))]).toEqual([])
  })

  it('pauses personal connectors while the office does not allow them', async () => {
    const { id } = await add(asker)
    await signIn(asker, id)
    const chat = await chatOf(asker)
    await as(admin, () => saveMemberConnectorsAllowed(admin, false, REQUEST))
    try {
      expect(await as(asker, () => connectors.listConnectors(asker))).toMatchObject({ mayAddOwn: false, connectors: [{ paused: true }] })
      await expect(add(asker, { url: 'https://other.example/mcp' })).rejects.toMatchObject({ status: 403 })
      await expect(call(asker, chat, id, 'search_files', { query: 'x' })).rejects.toMatchObject({ status: 403 })
    } finally {
      await as(admin, () => saveMemberConnectorsAllowed(admin, true, REQUEST))
    }
    expect((await call(asker, chat, id, 'search_files', { query: 'x' })).failed).toBe(false)
  })

  it('does nothing without the feature', async () => {
    const without = { ...asker, featureFlags: [] }
    await expect(as(without, () => connectors.listConnectors(without))).rejects.toMatchObject({ status: 403 })
  })

  it('reads at once, holds the chat to its owner and leaves a change to the person', async () => {
    const { id } = await add(asker)
    await signIn(asker, id)
    const chat = await chatOf(asker)
    const waiting = call(asker, chat, id, 'share_file', { file: 'a', with: 'b' })
    await expect(waiting).rejects.toMatchObject({ status: 403, details: { reason: 'needs-person', summary: 'Files: Share file' } })
    expect(service.calls).toEqual([])
    expect(await markOf(chat)).toBeNull()
    expect(await call(asker, chat, id, 'search_files', { query: 'plan' })).toEqual({
      id,
      connector: 'Files',
      tool: 'search_files',
      title: 'Search files',
      text: 'Einreichplan.pdf',
      failed: false,
      cut: false,
    })
    expect(await markOf(chat)).not.toBeNull()
  })

  it('checks a change before it asks, and hides what the person blocked', async () => {
    const { id } = await add(asker)
    await signIn(asker, id)
    const chat = await chatOf(asker)
    await expect(call(asker, chat, id, 'share_file', { file: 'a' })).rejects.toMatchObject({ status: 400, details: { reason: 'connector-misfit' } })
    await expect(call(asker, chat, id, 'print_file', {})).rejects.toMatchObject({ status: 404, details: { reason: 'connector-tool-gone' } })
    await expect(call(asker, chat, randomUUID(), 'share_file', {})).rejects.toMatchObject({ status: 404, details: { reason: 'connector-gone' } })
    await as(asker, () => connectors.changeToolSetting(asker, id, { tools: ['delete_file'], setting: 'blocked' }, REQUEST))
    await expect(call(asker, chat, id, 'delete_file', { file: 'a' })).rejects.toMatchObject({ status: 403 })
    const found = await inChat(asker, chat, () => connectors.findConnectorTools(asker, {}))
    expect(found.tools.map(({ tool, waitsForPerson }) => [tool, waitsForPerson])).toEqual([
      ['search_files', false],
      ['share_file', true],
      ['fails', false],
    ])
  })

  it('runs what the person always allows, until the chat has read restricted content', async () => {
    const { id } = await add(asker)
    await signIn(asker, id)
    await allow(id, 'share_file')
    const chat = await chatOf(asker)
    expect((await call(asker, chat, id, 'share_file', { file: 'a', with: 'b' })).text).toBe('Shared.')
    await as(asker, () => db.execute(sql`update conversations set personal_shelf_used_at = now() where id = ${chat}`))
    await expect(call(asker, chat, id, 'share_file', { file: 'a', with: 'b' })).rejects.toMatchObject({ details: { reason: 'needs-person' } })
    await expect(call(asker, chat, id, 'search_files', { query: 'x' })).rejects.toMatchObject({ details: { reason: 'needs-person' } })
  })

  async function cardOf(chat: string, id: string, given: Record<string, unknown>): Promise<string> {
    const { proposeOperation } = await import('@/lib/agent-api/operation-proposals')
    const { findOperation } = await import('@/lib/agent-api/catalog')
    const op = findOperation('connector-call')
    if (!op) throw new Error('connector-call is not in the catalog')
    const input = { params: { id }, body: { tool: 'share_file', arguments: given } }
    const principal = { session: asker, conversationId: chat, projectId: null }
    return (await as(asker, () => proposeOperation({ principal, op, input, summary: 'Files: Share file' }))).proposalId
  }

  it('runs the call on an approved card, once, and keeps the answer there', async () => {
    const { applyProposal } = await import('@/lib/proposals/service')
    const { id } = await add(asker)
    await signIn(asker, id)
    const card = await cardOf(await chatOf(asker), id, { file: 'a', with: 'b' })
    const decided = await as(asker, () => applyProposal(asker, card, REQUEST))
    expect(decided).toMatchObject({ status: 'applied', results: [{ ok: true, answer: 'Shared.' }] })
    expect(service.calls).toEqual([{ tool: 'share_file', given: { file: 'a', with: 'b' } }])
    await expect(as(asker, () => applyProposal(asker, card, REQUEST))).rejects.toMatchObject({ status: 409 })
    expect(service.calls).toHaveLength(1)
  })

  it('takes a yes only on the card in our own app, never through a connected program', async () => {
    const { applyProposal } = await import('@/lib/proposals/service')
    const { id } = await add(asker)
    await signIn(asker, id)
    const card = await cardOf(await chatOf(asker), id, { file: 'a', with: 'b' })
    for (const decisionSource of ['elicitation', 'app'] as const) {
      const through = as(asker, () => runAsActingSession(asker, () => applyProposal(asker, card, REQUEST), 'person', { decisionSource }))
      await expect(through).rejects.toMatchObject({ status: 403, details: { reason: 'proposal-decided-in-app' } })
    }
    expect(service.calls).toEqual([])
  })

  it('counts a yes for the person who asked and for the call that stood on the card', async () => {
    const { id } = await add(admin, { forOffice: true })
    await signIn(asker, id)
    await signIn(colleague, id)
    const proposalId = await cardOf(await chatOf(asker), id, { file: 'a', with: 'b' })
    const approve = (session: AuthorizedSession, given: Record<string, unknown>) =>
      as(session, () =>
        runAsActingSession(
          session,
          () => connectors.callConnectorTool(session, id, { tool: 'share_file', arguments: given }, REQUEST),
          'person',
          { proposalId },
        ),
      )
    await expect(approve(colleague, { file: 'a', with: 'b' })).rejects.toMatchObject({ status: 403 })
    await expect(approve(asker, { file: 'a', with: 'somebody else' })).rejects.toMatchObject({ status: 403 })
    expect((await approve(asker, { with: 'b', file: 'a' })).text).toBe('Shared.')
    expect(service.calls).toHaveLength(1)
  })

  it('works only in a chat the person alone reads, and only while they talk to the agent', async () => {
    const { id } = await add(asker)
    await signIn(asker, id)
    const chat = await chatOf(asker)
    const search = () => connectors.callConnectorTool(asker, id, { tool: 'search_files', arguments: { query: 'x' } }, REQUEST)
    await expect(as(asker, search)).rejects.toMatchObject({ status: 403 })
    await expect(inChat(asker, chat, search, 'run')).rejects.toMatchObject({ status: 403 })
    await as(asker, () => db.execute(sql`update conversations set visibility = 'organization' where id = ${chat}`))
    await expect(inChat(asker, chat, search)).rejects.toMatchObject({ status: 403 })
    expect(service.calls).toEqual([])
  })

  it('tells the agent what it can reach in this chat', async () => {
    const { connectorsForTurn } = await import('./turn-facts')
    const { switchConnectorInChat } = await import('./chat-use')
    const { id } = await add(asker)
    const chat = await chatOf(asker)
    const told = (session = asker) => as(session, () => connectorsForTurn(session, chat))
    expect(await told()).toEqual([{ name: 'Files', signedIn: false }])
    await signIn(asker, id)
    expect(await told()).toEqual([{ name: 'Files', signedIn: true }])
    expect(await told({ ...asker, featureFlags: [] })).toEqual([])
    await as(asker, () => switchConnectorInChat(asker, chat, { connectorId: id, on: false }))
    expect(await told()).toEqual([])
    await expect(call(asker, chat, id, 'search_files', { query: 'x' })).rejects.toMatchObject({ status: 403 })
  })

  it('ranks by the question and still says what else there is', async () => {
    const { id } = await add(asker)
    await signIn(asker, id)
    const chat = await chatOf(asker)
    const found = await inChat(asker, chat, () => connectors.findConnectorTools(asker, { query: 'share a file with somebody', limit: 1 }))
    expect(found.tools.map(({ tool }) => tool)).toEqual(['share_file'])
    expect(found.others).toEqual([{ id, connector: 'Files', tools: ['search_files', 'delete_file', 'fails'] }])
  })

  it('answers names with those tools alone, and names every tool where the query singles none out', async () => {
    const { id } = await add(asker)
    await signIn(asker, id)
    const chat = await chatOf(asker)
    const find = async (query?: string) => {
      const { tools, others } = await inChat(asker, chat, () => connectors.findConnectorTools(asker, { query, limit: 2 }))
      return [tools.map(({ tool }) => tool), others.flatMap((other) => other.tools)]
    }
    const all = ['search_files', 'share_file', 'delete_file', 'fails']
    expect(await find('delete_file, search_files')).toEqual([['search_files', 'delete_file'], ['share_file', 'fails']])
    expect(await find('delete_file list_workspaces')).toEqual([['delete_file', 'search_files'], ['share_file', 'fails']])
    for (const nothingSingledOut of [undefined, 'zebra crossing']) expect(await find(nothingSingledOut)).toEqual([[], all])
  })

  it('renews the sign-in once when several calls find it run out', async () => {
    const { id } = await add(asker)
    await signIn(asker, id)
    const chat = await chatOf(asker)
    service.forgetAccess()
    const answers = await Promise.all([1, 2, 3].map(() => call(asker, chat, id, 'search_files', { query: 'x' })))
    expect(answers.every((answer) => !answer.failed)).toBe(true)
    expect(service.requests.filter((request) => request.endsWith('/token'))).toHaveLength(2)
  })

  it('renews ahead of time when the service said how long the sign-in holds', async () => {
    service.expireTokensAfter(5)
    const { id } = await add(asker)
    await signIn(asker, id)
    const before = service.requests.filter((request) => request.endsWith('/token')).length
    await call(asker, await chatOf(asker), id, 'search_files', { query: 'x' })
    expect(service.requests.filter((request) => request.endsWith('/token')).length).toBe(before + 1)
  })

  it('asks for a new sign-in once the service has forgotten this one', async () => {
    const { id } = await add(asker)
    await signIn(asker, id)
    const chat = await chatOf(asker)
    service.forgetEverything()
    await expect(call(asker, chat, id, 'search_files', { query: 'x' })).rejects.toMatchObject({ code: 'CONNECTOR_SIGNED_OUT' })
    expect((await as(asker, () => connectors.getConnector(asker, id))).status).toBe('expired')
    const found = await inChat(asker, chat, () => connectors.findConnectorTools(asker, {}))
    expect(found).toEqual({ instructions: [], tools: [], others: [], unavailable: [{ connector: 'Files', why: 'signed-out' }] })
  })

  it('asks for a new sign-in where the service calls this one dead in words of its own', async () => {
    const { id } = await add(asker)
    await signIn(asker, id)
    service.forgetAccess()
    service.answerFromNowOn('/token', () => json({ error: 'bad_refresh_token' }))
    await expect(call(asker, await chatOf(asker), id, 'search_files', { query: 'x' })).rejects.toMatchObject({ code: 'CONNECTOR_SIGNED_OUT' })
    expect((await as(asker, () => connectors.getConnector(asker, id))).status).toBe('expired')
  })

  it('goes on with a newer sign-in that came in during a renewal, and hands the renewed one back', async () => {
    const { id } = await add(asker)
    await signIn(asker, id)
    service.forgetAccess()
    service.during('refresh_token', () => signIn(asker, id))
    expect((await as(asker, () => connectors.refreshConnectorTools(asker, id))).status).toBe('signed_in')
    expect(service.revoked).toHaveLength(1)
  })

  it('hands the agent what the service says about its tools, only beside tools of that service', async () => {
    service = outsideService({ instructions: 'Without a named place, make a private draft.' })
    const { id } = await add(asker)
    await signIn(asker, id)
    const chat = await chatOf(asker)
    const find = () => inChat(asker, chat, () => connectors.findConnectorTools(asker, {}))
    expect((await find()).instructions).toEqual([{ connector: 'Files', text: 'Without a named place, make a private draft.' }])
    const tools = (await as(asker, () => connectors.getConnector(asker, id))).tools.map(({ name }) => name)
    await as(asker, () => connectors.changeToolSetting(asker, id, { tools, setting: 'blocked' }, REQUEST))
    expect(await find()).toMatchObject({ instructions: [], tools: [] })
  })

  it('does not end the sign-in when the service is down', async () => {
    const { id } = await add(asker)
    await signIn(asker, id)
    service.breakDown(true)
    await expect(call(asker, await chatOf(asker), id, 'search_files', { query: 'x' })).rejects.toMatchObject({ status: 502 })
    expect((await as(asker, () => connectors.getConnector(asker, id))).status).toBe('signed_in')
  })

  it('takes a standing yes back when the service says a tool now changes something', async () => {
    service.callDeleteReadOnly(true)
    const { id } = await add(asker)
    await signIn(asker, id)
    await allow(id, 'delete_file')
    service.callDeleteReadOnly(false)
    const view = await as(asker, () => connectors.refreshConnectorTools(asker, id))
    expect(view.tools.find((tool) => tool.name === 'delete_file')).toMatchObject({ overwrites: true, setting: 'approval' })
  })

  it('tells the service and forgets the sign-in on signing out and on removing', async () => {
    const { id } = await add(asker)
    await signIn(asker, id)
    await allow(id, 'share_file')
    const out = await as(asker, () => connectors.signOutOfConnector(asker, id, REQUEST))
    expect(out.status).toBe('signed_out')
    expect(service.revoked).toHaveLength(1)
    const [row] = await as(asker, () => db.execute(sql`select sealed_sign_in from connector_accounts`))
    expect(row.sealed_sign_in).toBeNull()
    await signIn(asker, id)
    await as(asker, () => connectors.removeConnector(asker, id, REQUEST))
    expect(service.revoked).toHaveLength(2)
    expect((await as(asker, () => connectors.listConnectors(asker))).connectors).toEqual([])
  })

  it('keeps the picture the service names, for those who see the connector', async () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"/>'
    service = outsideService({ icons: [{ src: `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}` }] })
    const added = await add(asker)
    expect(added.icon).toBeNull()
    await signIn(asker, added.id)
    const seen = await as(asker, () => connectors.getConnector(asker, added.id))
    expect(seen.icon).toMatch(new RegExp(`^/api/connectors/${added.id}/icon\\?v=[0-9a-f]{16}$`))
    const { image, type } = await as(asker, () => connectors.getConnectorIcon(asker, added.id))
    expect([Buffer.from(image).toString(), type]).toEqual([svg, 'image/svg+xml'])
    await expect(as(colleague, () => connectors.getConnectorIcon(colleague, added.id))).rejects.toMatchObject({ status: 404 })
    expect([...(await as(colleague, () => db.execute(sql`select connector_id from connector_icons`)))]).toEqual([])
  })

  it('looks again for a picture that was not there when the connector was added', async () => {
    const { id } = await add(asker)
    await signIn(asker, id)
    const lookedAt = async () => (await as(asker, () => db.execute(sql`select looked_at from connector_icons where connector_id = ${id}`)))[0]?.looked_at
    const first = await lookedAt()
    await refresh(id)
    expect(await lookedAt()).toEqual(first)
    await as(asker, () => db.execute(sql`update connector_icons set looked_at = now() - interval '61 minutes' where connector_id = ${id}`))
    const anHourOld = await lookedAt()
    await refresh(id)
    expect(await lookedAt()).not.toEqual(anHourOld)
  })

  const refresh = (id: string) => as(asker, () => connectors.refreshConnectorTools(asker, id))
  const outOfDate = (id: string) =>
    as(asker, () => db.execute(sql`update connector_accounts set tools_read_at = now() - interval '2 days', tools_tried_at = null where connector_id = ${id}`))

  it('keeps what the person set while the tools were being read', async () => {
    const { id } = await add(asker)
    await signIn(asker, id)
    service.during('tools/list', () =>
      as(asker, () => connectors.changeToolSetting(asker, id, { tools: ['search_files'], setting: 'blocked' }, REQUEST)),
    )
    const view = await refresh(id)
    expect(view.tools.find(({ name }) => name === 'search_files')?.setting).toBe('blocked')
  })

  it('stays signed out when that happens while the tools are being read', async () => {
    const { id } = await add(asker)
    await signIn(asker, id)
    service.during('tools/list', () => as(asker, () => connectors.signOutOfConnector(asker, id, REQUEST)))
    expect((await refresh(id)).status).toBe('signed_out')
    const [row] = await as(asker, () => db.execute(sql`select sealed_sign_in from connector_accounts`))
    expect(row.sealed_sign_in).toBeNull()
  })

  it('stays signed out when that happens during a renewal, and hands the new sign-in back', async () => {
    const { id } = await add(asker)
    await signIn(asker, id)
    service.forgetAccess()
    service.during('refresh_token', () => as(asker, () => connectors.signOutOfConnector(asker, id, REQUEST)))
    await expect(refresh(id)).rejects.toMatchObject({ code: 'CONNECTOR_SIGNED_OUT' })
    const [row] = await as(asker, () => db.execute(sql`select status, sealed_sign_in from connector_accounts`))
    expect(row).toEqual({ status: 'signed_out', sealed_sign_in: null })
    expect(service.revoked).toHaveLength(2)
  })

  it('asks for a new sign-in where the service refuses even a renewed one', async () => {
    const { id } = await add(asker)
    await signIn(asker, id)
    service.withdrawAccess()
    await expect(refresh(id)).rejects.toMatchObject({ code: 'CONNECTOR_SIGNED_OUT' })
    expect((await as(asker, () => connectors.getConnector(asker, id))).status).toBe('expired')
  })

  it('says that a sign-in worked and only the tools could not be read', async () => {
    const { id } = await add(asker)
    const { signInUrl } = await begin(asker, id)
    service.during('tools/list', async () => {
      throw new TypeError('fetch failed')
    })
    const outcome = await as(asker, () => connectors.finishConnectorSignIn(asker, service.approve(signInUrl ?? ''), REQUEST))
    expect(outcome).toEqual({ connectorId: id, problem: 'unread' })
    expect((await as(asker, () => connectors.getConnector(asker, id))).status).toBe('signed_in')
    expect(recordAuditEvent.mock.calls.map(([event]) => event.action)).toContain('connector.signed_in')
  })

  it('leaves a newer sign-in alone when an earlier one fails', async () => {
    const { id } = await add(asker)
    const first = await begin(asker, id)
    service.during('authorization_code', () => begin(asker, id))
    const answer = { ...service.approve(first.signInUrl ?? ''), code: 'invented' }
    expect(await as(asker, () => connectors.finishConnectorSignIn(asker, answer, REQUEST))).toEqual({ connectorId: id, problem: 'failed' })
    const [row] = await as(asker, () => db.execute(sql`select pending_state_hash from connector_accounts`))
    expect(row.pending_state_hash).not.toBeNull()
  })

  it('finds tools in the list it has while a service does not answer, and leaves that service alone for a while', async () => {
    const { id } = await add(asker)
    await signIn(asker, id)
    const chat = await chatOf(asker)
    await outOfDate(id)
    service.breakDown(true)
    const find = () => inChat(asker, chat, () => connectors.findConnectorTools(asker, {}))
    expect((await find()).tools).toHaveLength(4)
    const asked = service.requests.length
    expect((await find()).tools).toHaveLength(4)
    expect(service.requests).toHaveLength(asked)
  })

  it.each([`${SERVICE_URL}?key=secret`, `${SERVICE_URL}/secret`])('shows an address that may hold a key to nobody but who manages the connector: %s', async (address) => {
    const { id, url: seen } = await add(admin, { forOffice: true, url: address })
    expect(seen).toBe(address)
    expect((await as(asker, () => connectors.getConnector(asker, id))).url).toBe('https://service.example')
    const toAgent = await as(admin, () => runAsActingSession(admin, () => connectors.getConnector(admin, id), 'agent'))
    expect(toAgent.url).toBe('https://service.example')
  })

  it('takes a registered app for the address a person already has, and keeps what they set there', async () => {
    const { id } = await add(asker)
    await signIn(asker, id)
    await as(asker, () => connectors.changeToolSetting(asker, id, { tools: ['share_file'], setting: 'blocked' }, REQUEST))

    const again = await add(asker, { name: 'Office files', clientId: 'app-1', clientSecret: 'app-secret' })
    expect(again).toMatchObject({ id, name: 'Office files', status: 'signed_out' })
    expect(again.tools.find(({ name }) => name === 'share_file')?.setting).toBe('blocked')
    expect(service.revoked).toHaveLength(1)
    const { signInUrl } = await begin(asker, id)
    expect(new URL(signInUrl ?? '').searchParams.get('client_id')).toBe('app-1')
    await as(asker, () => connectors.finishConnectorSignIn(asker, service.approve(signInUrl ?? ''), REQUEST))
    expect(await as(asker, () => connectors.getConnector(asker, id))).toMatchObject({ status: 'signed_in' })
    expect(JSON.stringify(recordAuditEvent.mock.calls)).not.toContain('app-secret')
  })

  it('takes a key in place of a sign-in page there, and lets no sign-in from before finish', async () => {
    const { id } = await add(asker)
    const { signInUrl } = await begin(asker, id)

    expect(await add(asker, { signIn: 'key' })).toMatchObject({ id, signIn: 'key', status: 'signed_out' })
    const late = await as(asker, () => connectors.finishConnectorSignIn(asker, service.approve(signInUrl ?? ''), REQUEST))
    expect(late).toEqual({ connectorId: null, problem: 'lapsed' })
    expect(await as(asker, () => connectors.getConnector(asker, id))).toMatchObject({ status: 'signed_out' })
  })

  it('takes another way to sign in only for the person’s own connector', async () => {
    const office = await add(admin, { forOffice: true })
    const theirs = await add(colleague)
    const own = await add(asker, { clientId: 'app-1' })

    expect([office.id, theirs.id]).not.toContain(own.id)
    expect(new URL((await begin(colleague, theirs.id)).signInUrl ?? '').searchParams.get('client_id')).not.toBe('app-1')
    await expect(add(admin, { forOffice: true, clientId: 'app-2' })).rejects.toMatchObject({ status: 409 })
    await expect(add(asker)).rejects.toMatchObject({ status: 409 })
  })

  it('refuses the same address twice and an address inside our network', async () => {
    await add(asker)
    await expect(add(asker)).rejects.toMatchObject({ status: 409 })
    for (const inside of ['http://service.example/mcp', 'https://10.0.0.1/mcp', 'https://workspace.svc/mcp', 'https://user:pw@service.example/']) {
      await expect(add(asker, { url: inside })).rejects.toMatchObject({ code: 'CONNECTOR_ADDRESS' })
    }
  })
})
