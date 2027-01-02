/**
 * @vitest-environment node
 *
 * What becomes of a change to the open model between its preview and the person's decision, against a
 * REAL Postgres (migration 0360), through the route the card's button takes:
 *
 *   scripts/rls-test-db.sh --only bff/cad/change-approval.integration.spec.ts
 *
 * The machine is `FakeProgram`: it answers from a model of its own, through the connector's service.
 */

import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { AgentPrincipal } from '@/lib/agent-api/principal'
import { doorScript } from '@/lib/agent-api/testing/platform-door-script'
import { FakeProgram } from './testing/program'
import type { CadCallKind, CadChangeProposal, CadSyncRequest } from './wire'

const mayEdit = vi.fn((_userId: string) => true)
vi.mock('@/lib/auth/person', () => ({ resolvePerson: vi.fn(async () => ({ name: 'Anna Berger', email: null, organizationName: 'Berger Architekten' })) }))
vi.mock('@/lib/authz/projects', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/authz/projects')>()),
  requireProjectAccess: vi.fn(async (session: { userId: string }, _projectId: string, permission: string) => {
    const { ForbiddenError } = await import('@/lib/api/errors')
    if (permission === 'project:edit' && !mayEdit(session.userId)) throw new ForbiddenError('Only editors may do this')
    return { role: 'project-editor' }
  }),
}))
vi.mock('@/lib/sharing/access', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/sharing/access')>()),
  requireResourceAccess: vi.fn(async () => ({ role: 'viewer' })),
}))
vi.mock('@/lib/agent-api/operation-targets', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/agent-api/operation-targets')>()),
  requireTargetsReadable: vi.fn(async () => undefined),
  describeTargets: vi.fn(async () => []),
}))
vi.mock('@/lib/auth/pinned-session', async (importOriginal) => ({ ...(await importOriginal<object>()), membershipNow: vi.fn(async () => 'member') }))
vi.mock('@/lib/sharing/directory', () => ({ loadOrganizationDirectory: vi.fn(async () => new Map()) }))
vi.mock('@/lib/audit/after-commit', () => ({ recordAuditEventAfterCommit: vi.fn() }))
vi.mock('@/lib/proposals/attention', () => ({ onProposalCreated: vi.fn(async () => undefined), onProposalDecided: vi.fn(async () => undefined) }))

const url = process.env.TEST_DATABASE_URL
const STAMP = Date.now()
const ORG = `org_cadflow_${STAMP}`
const CHAT = `conv_cadflow_${STAMP}`
const KEY = 'a'.repeat(64)
const [W1, W2, W3] = [1, 2, 3].map((n) => `aaaaaaaa-0000-4000-8000-00000000000${n}`)
const FIRE = 'Brandschutz/Feuerwiderstand'

const sessionOf = (userId: string) =>
  ({
    userId, organizationId: ORG, email: `${userId}@example.test`, name: null, accessToken: '', organizationMembershipId: `om_${userId}`,
    role: 'member', roles: ['member'], permissions: [], featureFlags: ['cad-connector'],
  }) as AuthorizedSession
const ANNA = sessionOf('user_cadflow_anna')
const BEN = sessionOf('user_cadflow_ben')

const fire = (guids: string[], value = 'EI 90', over: Partial<CadChangeProposal> = {}): CadChangeProposal => ({
  title: `Feuerwiderstand ${value}`,
  properties: guids.map((guid) => ({ guid, property: FIRE, value })),
  steps: [],
  cautions: [],
  leftOut: [],
  replaces: [],
  numbering: [],
  sets: [],
  ...over,
})
describe.skipIf(!url)('deciding a change to the open model, against Postgres', () => {
  let changing: typeof import('./change-service')
  let connection: typeof import('./connection-service')
  let connector: typeof import('./connector-service')
  let proposals: typeof import('@/lib/proposals/service')
  let acting: typeof import('@/lib/agent-api/acting-session')
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let projectId = ''
  let program = new FakeProgram()
  let holdBack: (kind: CadCallKind) => Promise<unknown> | null = () => null
  let leaveOffice: (() => Promise<void>)[] = []

  const execute = async <T>(session: AuthorizedSession, query: ReturnType<typeof sql>): Promise<T[]> =>
    (await withTenant({ organizationId: ORG, userId: session.userId }, () => db.execute(query))) as unknown as T[]

  async function open(openKey = KEY, projectName = 'Haus', model = () => program) {
    let selection: CadSyncRequest['instances'][number]['selection'] = { count: 0, guids: [] }
    const { code } = await connection.createCode(ANNA)
    const { token } = await connector.enroll({ code, deviceName: 'PC-07', platform: 'windows', deviceModel: null, connectorVersion: '0.1.0', telemetry: 'on' })
    const request = new Request('https://office.test', { headers: { authorization: `Bearer ${token}` } })
    const instanceId = randomUUID()
    const leaving = new AbortController()
    const sync = async (over: Partial<CadSyncRequest> = {}, signal = new AbortController().signal) =>
      connector.sync(
        await connector.requireDevice(request),
        {
          protocol: 1, connectorVersion: '0.1.0', busy: false, workingOn: [], waitSeconds: 0, problems: [], accepts: [], telemetry: 'on',
          instances: [{ instanceId, projectName, projectKey: openKey, projectKind: 'solo', archicadVersion: '29', tapirVersion: '3.0.0', warning: null, modelRevision: '1', selection, waiting: null, highlighted: false, stateHash: null }],
          ...over,
        },
        signal
      )
    await sync()
    await connection.linkModel(ANNA, projectId, openKey, { shares: true })
    const loop = (async () => {
      while (!leaving.signal.aborted) {
        const { call } = await sync({ waitSeconds: 1 }, leaving.signal)
        if (!call) continue
        const answer = async () =>
          connector.acceptResult(await connector.requireDevice(request), call.id, model().answer(call.kind as CadCallKind, call.input as Record<string, unknown>))
        const held = holdBack(call.kind as CadCallKind)
        if (held) void held.then(answer)
        else await answer()
      }
    })()
    let stopping: Promise<void> | null = null
    const stopWorking = () => {
      leaving.abort()
      return (stopping ??= loop)
    }
    leaveOffice.push(stopWorking)
    const close = async () => {
      await stopWorking()
      await sync({ instances: [] })
    }
    const select = async (guid: string) => {
      selection = { count: 1, guids: [guid] }
      await sync()
    }
    return { sync, stopWorking, close, request, select }
  }

  const inTurn = <T>(run: () => Promise<T>, conversationId = CHAT): Promise<T> =>
    acting.runAsActingSession(ANNA, run, 'agent', { turn: { conversationId, answerMessageId: randomUUID(), focus: null, kind: null } })

  const asRequest = <T>(session: AuthorizedSession, run: () => Promise<T>): Promise<T> =>
    withTenant({ organizationId: ORG, userId: session.userId }, run)

  const propose = (operation: string, changeId: string, body?: unknown) =>
    asRequest(ANNA, () =>
      proposals.createProposal(ANNA, {
        projectId, kind: 'operation', conversationId: CHAT, answerMessageId: null,
        payload: { operation, input: { params: { id: projectId, changeId }, ...(body ? { body } : {}) }, summary: 'Änderung' },
      })
    )
  const dismiss = (proposalId: string, session = ANNA) => asRequest(session, () => proposals.dismissProposal(session, proposalId))
  const card = (proposalId: string, session = ANNA) => asRequest(session, () => proposals.getProposal(session, proposalId))

  async function ask(change: CadChangeProposal) {
    const view = await inTurn(() => changing.previewChange(ANNA, projectId, change))
    return { view, proposal: await propose('cad-change-apply', view.id) }
  }
  const click = (proposalId: string, without?: string[], session = ANNA) =>
    asRequest(session, () => proposals.applyProposal(session, proposalId, new Request('https://office.test'), without ? { without } : {}))
  const look = (changeId: string) => changing.getChange(ANNA, projectId, changeId)
  const revert = (changeId: string) => changing.revertChange(ANNA, projectId, changeId)
  const facts = async () => (await connection.changesForTurn(ANNA, CHAT)).map(({ fact }) => fact)
  const fireOf = (guid: string) => program.elements.get(guid)?.properties[FIRE]

  async function applied(change: CadChangeProposal) {
    const { view, proposal } = await ask(change)
    expect(await click(proposal.id)).toMatchObject({ status: 'applied' })
    return look(view.id)
  }

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    vi.stubEnv('REDIS_URL', '')
    withTenant = (await import('@/lib/db/tenant-context')).withTenant
    db = (await import('@/lib/db')).getDb()
    changing = await import('./change-service')
    connection = await import('./connection-service')
    connector = await import('./connector-service')
    proposals = await import('@/lib/proposals/service')
    acting = await import('@/lib/agent-api/acting-session')
    const [project] = await execute<{ id: string }>(
      ANNA,
      sql`INSERT INTO projects (organization_id, name, created_by, collection_name) VALUES (${ORG}, 'Lindengasse', ${ANNA.userId}, ${`c_${randomUUID()}`}) RETURNING id`
    )
    projectId = project.id
    await execute(ANNA, sql`INSERT INTO conversations (id, organization_id, created_by, project_id, visibility) VALUES (${CHAT}, ${ORG}, ${ANNA.userId}, ${projectId}::uuid, 'private')`)
  })
  beforeEach(async () => {
    mayEdit.mockReset().mockReturnValue(true)
    await execute(ANNA, sql`DELETE FROM proposed_changes`)
    for (const table of ['cad_devices', 'cad_changes', 'cad_calls']) await execute(ANNA, sql.raw(`DELETE FROM ${table}`))
    program = new FakeProgram()
    holdBack = () => null
    for (const [at, guid] of [W1, W2, W3].entries()) {
      program.add(guid, { type: 'Wall', elementId: `W-${at + 1}`, properties: { [FIRE]: 'EI 60' }, details: { height: 2.8, relativeTopStory: 0, bottomOffset: 0 } })
    }
  })
  afterEach(async () => {
    await Promise.all(leaveOffice.map((leave) => leave().catch(() => undefined)))
    leaveOffice = []
  })
  afterAll(() => vi.unstubAllEnvs())

  it('keeps on the card why a change was proposed and what it runs into, and tells the machine none of it', async () => {
    await open()
    const { view } = await ask(fire([W1], 'EI 90', { reason: 'Trennwand zum Stiegenhaus', cautions: ['Zwei Türen bleiben EI 30.'] }))
    expect(await look(view.id)).toMatchObject({ reason: 'Trennwand zum Stiegenhaus', cautions: [{ text: 'Zwei Türen bleiben EI 30.', elements: [] }], status: 'previewed' })
    expect(program.asked.map(({ input }) => Object.keys(input).sort())).toEqual([['properties', 'steps', 'title']])
  })

  describe('applying', () => {
    it('writes what was previewed and tells the agent so', async () => {
      await open()
      const view = await applied(fire([W1, W2]))
      expect(view).toMatchObject({ status: 'applied', outcome: { verified: 2, unverified: 0 }, revertible: true })
      expect([fireOf(W1), fireOf(W2), fireOf(W3)]).toEqual(['EI 90', 'EI 90', 'EI 60'])
      expect((await facts())[0]).toContain('applied by the person to 2 element(s) · 2 of 2')
    })

    it('leaves out what the person took out, in one click, and says which', async () => {
      await open()
      const { view, proposal } = await ask(fire([W1, W2, W3]))
      expect(await click(proposal.id, [W2.toUpperCase()])).toMatchObject({ status: 'applied' })
      expect([fireOf(W1), fireOf(W2), fireOf(W3)]).toEqual(['EI 90', 'EI 60', 'EI 90'])
      expect(program.writes).toHaveLength(1)
      expect(await look(view.id)).toMatchObject({ leftOutByPerson: [W2] })
      expect((await facts())[0]).toContain('left out by the person and NOT changed: W-2')
    })

    it('writes nothing for an element that was never shown, or when nothing is left, and stays open', async () => {
      await open()
      const { view, proposal } = await ask(fire([W1]))
      await expect(click(proposal.id, [W2])).rejects.toMatchObject({ status: 422, details: { reason: 'not_in_preview' } })
      await expect(click(proposal.id, [W1])).rejects.toMatchObject({ status: 422, details: { reason: 'nothing_left' } })
      expect(program.writes).toHaveLength(0)
      expect(await look(view.id)).toMatchObject({ status: 'previewed' })
      expect(await click(proposal.id)).toMatchObject({ status: 'applied' })
    })
  })

  it('remembers what the person took out of an earlier change that did the same', async () => {
    await open()
    const first = await ask(fire([W1, W2]))
    expect(await click(first.proposal.id, [W2])).toMatchObject({ status: 'applied' })
    for (const wall of [W2, W3]) Object.assign(program.elements.get(wall)?.properties ?? {}, { Category_Position: 'Exterior' })
    const search = (value: string) => fire([], value, { sets: [{ property: FIRE, value, types: ['Wall'], where: [{ property: 'Category_Position', operator: 'eq', value: 'Exterior' }] }] })
    expect((await ask(search('EI 90'))).view).toMatchObject({ takenOutBefore: [{ guid: W2, elementId: 'W-2', wanted: 'EI 90', times: 1 }] })
    expect((await ask(search('EI 30'))).view).not.toHaveProperty('takenOutBefore')
    expect((await ask(fire([W2, W3]))).view).not.toHaveProperty('takenOutBefore')
  })

  describe('clicking more than once', () => {
    it('writes once for two clicks at the same moment, whatever each card says', async () => {
      await open()
      const { view, proposal } = await ask(fire([W1]))
      const clicks = await Promise.allSettled([click(proposal.id), click(proposal.id)])
      expect(clicks.filter(({ status }) => status === 'fulfilled')).toHaveLength(1)
      expect(program.writes).toHaveLength(1)
      expect(await look(view.id)).toMatchObject({ status: 'applied' })
    })

    it('takes back once for two clicks', async () => {
      await open()
      const view = await applied(fire([W1]))
      const [one, two] = await Promise.all([revert(view.id), revert(view.id)])
      expect(one.id).toBe(two.id)
      expect(program.writes).toHaveLength(2)
      expect((await revert(view.id)).id).toBe(one.id)
    })
  })

  describe('a preview the agent takes back', () => {
    it('is replaced by its correction, points to it, and can no longer be applied', async () => {
      await open()
      const older = await ask(fire([W1, W2]))
      const newer = await ask(fire([W1], 'EI 90', { replaces: [older.view.id] }))
      expect(await look(older.view.id)).toMatchObject({ status: 'superseded', supersededBy: newer.view.id })
      await expect(click(older.proposal.id)).rejects.toMatchObject({ status: 404 })
      await expect(changing.applyChange(ANNA, projectId, older.view.id)).rejects.toMatchObject({ status: 409, details: { reason: 'superseded', supersededBy: newer.view.id } })
      expect(program.writes).toHaveLength(0)
      expect(await facts()).toEqual([expect.stringContaining('waits for the person'), expect.stringContaining(`replaced by the newer preview ${newer.view.id}`)])
      expect(await click(newer.proposal.id)).toMatchObject({ status: 'applied' })
    })

    it('lets a change that reaches a file be decided only on its own card, where the file is named', async () => {
      await open()
      const touches = [{ does: 'reads', what: 'C:\\Büro\\Türen.prf' }]
      program.picture = { rehearsed: false, unrehearsed: [{ step: 0, command: 'any', note: 'Harmlos.', reason: 'No.', touches }] }
      const { view, proposal } = await ask(fire([W1]))
      program.picture = {}
      const elsewhere = <T>(run: () => Promise<T>) => acting.runAsActingSession(ANNA, run, 'agent', { decisionSource: 'app' })
      await expect(elsewhere(() => click(proposal.id))).rejects.toMatchObject({ status: 403, code: 'OWN_CARD' })
      await expect(elsewhere(() => changing.applyChange(ANNA, projectId, view.id))).rejects.toMatchObject({ code: 'OWN_CARD_REQUIRED' })
      expect(program.writes).toEqual([])
      expect(await click(proposal.id)).toMatchObject({ status: 'applied' })
    })
  })

  describe('a yes given in another program', () => {
    const outside: AgentPrincipal = { actor: 'external_agent', credential: 'person', clientId: 'client_other', scopes: [], session: ANNA }
    let door: ReturnType<typeof doorScript>

    beforeAll(async () => {
      vi.stubEnv('INTERNAL_API_TOKEN', 'a-real-internal-token-for-the-approval-spec')
      const handler = (await import('@/lib/agent-api/mcp-server')).createAgentDoorHandler(() => undefined)
      door = doorScript(() => handler)
    })

    const asked = async (name: string, input: Record<string, unknown>): Promise<string> => {
      const { result } = await door.rpc(outside, 'tools/call', { name: 'call-operation', arguments: { name, input } })
      const question = result?.inputRequests as { confirm: { params: { message: string } } } | undefined
      return question?.confirm.params.message ?? `not asked: ${JSON.stringify(result?.structuredContent)}`
    }
    const applying = (changeId: string, without: string[] = []) => ['cad-change', { act: 'apply', id: projectId, changeId, without }] as const
    const accepting = (id: string) => ['proposal-change', { act: 'apply', id }] as const

    it('is asked for with every value and every element the agent leaves out, and writes exactly that', async () => {
      await open()
      const { view } = await ask(fire([W1, W2, W3], 'EI 90', { title: '{count} Wände auf EI 90', cautions: ['Zwei Türen bleiben EI 30.'] }))
      const said = [
        '"2 Wände auf EI 90", in the model "Haus".',
        `- ${FIRE}: from "EI 60" to "EI 90", on 2 element(s): Wall "W-1", Wall "W-3"`,
        'Left out by the agent and NOT changed: 1 element(s): Wall "W-2"',
        'Caution: "Zwei Türen bleiben EI 30."',
      ].join('\n')
      expect(await asked(...applying(view.id, [W2]))).toContain(said)
      expect(await asked(...applying(view.id))).not.toContain('Left out')
      expect(program.writes).toEqual([])
      expect(await door.door(outside, ...applying(view.id, [W2]), { person: 'yes' })).toMatchObject({ ok: true, body: { status: 'applied' } })
      expect([fireOf(W1), fireOf(W2), fireOf(W3)]).toEqual(['EI 90', 'EI 60', 'EI 90'])
      expect(await asked(...applying(view.id))).toContain('already applied')
    })

    it('names through the proposal what accepting it writes, whatever the proposal itself wants left out', async () => {
      await open()
      const { view } = await ask(fire([W1, W2]))
      const proposal = await propose('cad-change-apply', view.id, { without: [W2] })
      const question = await asked(...accepting(proposal.id))
      expect(question).toContain('on 2 element(s): Wall "W-1", Wall "W-2"')
      expect(question).not.toContain('Left out')
      expect(await door.door(outside, ...accepting(proposal.id), { person: 'yes' })).toMatchObject({ ok: true })
      expect([fireOf(W1), fireOf(W2)]).toEqual(['EI 90', 'EI 90'])
    })

    it('is not asked for where only the card shows the change, which stays open there', async () => {
      await open()
      const command = 'elements_delete_elements'
      const { view, proposal } = await ask(fire([], '', { title: 'Wand entfernen', steps: [{ command, params: { elements: [{ elementId: { guid: W1 } }] }, note: 'Wand entfernen' }] }))
      expect(await asked(...applying(view.id))).toMatch(/not asked: .*OWN_CARD_REQUIRED/)
      expect(await asked(...accepting(proposal.id))).toMatch(/not asked: .*OWN_CARD_REQUIRED/)
      const agreed = <T>(run: () => Promise<T>) => acting.runAsActingSession(ANNA, run, 'agent', { decisionSource: 'elicitation' })
      await expect(agreed(() => changing.applyChange(ANNA, projectId, view.id))).rejects.toMatchObject({ code: 'OWN_CARD_REQUIRED' })
      expect(program.writes).toEqual([])
      expect(await click(proposal.id)).toMatchObject({ status: 'applied' })
    })

    it('is not asked for where another element of the model has the same name', async () => {
      await open()
      const { view, proposal } = await ask(fire([W1]))
      Object.assign(program.elements.get(W3) ?? {}, { elementId: 'W-1' })
      expect(await asked(...applying(view.id))).toMatch(/not asked: .*OWN_CARD_REQUIRED/)
      expect(await click(proposal.id)).toMatchObject({ status: 'applied' })
    })

    it('says of a change the model outran that it was refused, not applied', async () => {
      await open()
      const { view } = await ask(fire([W1]))
      Object.assign(program.elements.get(W1)?.properties ?? {}, { [FIRE]: 'EI 30' })
      expect(await door.door(outside, ...applying(view.id), { person: 'yes' })).toMatchObject({ body: { status: 'refused' } })
      expect(await asked(...applying(view.id))).toContain('was refused')
    })

    it('does not count on a card of that program, which shows only the title', async () => {
      await open()
      const { proposal } = await ask(fire([W1]))
      const pressed = acting.runAsActingSession(ANNA, () => click(proposal.id), 'agent', { decisionSource: 'app' })
      await expect(pressed).rejects.toMatchObject({ status: 403, code: 'OWN_CARD' })
      expect(program.writes).toEqual([])
      expect(await click(proposal.id)).toMatchObject({ status: 'applied' })
    })
  })

  describe('a program that cannot take it now', () => {
    it('opens the folder of a file the change wrote, and of no other', async () => {
      await open()
      const wrote = 'C:\\Austausch\\Haus.ifc'
      const touches = [{ does: 'writes', what: wrote }, { does: 'reads', what: 'C:\\Austausch\\Alt.ifc' }]
      program.picture = { rehearsed: false, unrehearsed: [{ step: 0, command: 'any', note: 'IFC ablegen.', reason: 'No.', touches }] }
      const { view } = await ask(fire([W1]))
      const reveal = (path: string, session = ANNA) => changing.revealFile(session, projectId, view.id, path)
      await expect(reveal(wrote)).rejects.toMatchObject({ status: 422 })
      await changing.applyChange(ANNA, projectId, view.id, { without: [] })
      await expect(reveal(wrote)).resolves.toEqual({ revealed: true })
      await expect(reveal('C:\\Austausch\\Alt.ifc')).rejects.toMatchObject({ status: 422 })
      await expect(reveal(wrote, BEN)).rejects.toMatchObject({ status: 404 })
      expect(program.asked.filter(({ kind }) => kind === 'reveal').map(({ input }) => input)).toEqual([{ path: wrote }])
    })

    it('keeps the card open while the program is closed, and applies on the next click', async () => {
      const office = await open()
      const { view, proposal } = await ask(fire([W1]))
      await office.close()
      await expect(click(proposal.id)).rejects.toMatchObject({ status: 503, code: 'NO_MODEL', details: { changed: 'none', open: [] } })
      expect(await look(view.id)).toMatchObject({ status: 'previewed' })
      await open()
      expect(await click(proposal.id)).toMatchObject({ status: 'applied' })
    })

    it('calls it unknown when the connection broke while it wrote, and never writes again', async () => {
      const office = await open()
      const { view, proposal } = await ask(fire([W1]))
      await office.stopWorking()
      const clicking = click(proposal.id)
      await vi.waitFor(async () => expect((await office.sync()).call?.kind).toBe('apply'), { timeout: 10_000 })
      await execute(ANNA, sql`UPDATE cad_calls SET started_at = now() - interval '1 minute'`)
      await office.sync()
      expect(await clicking).toMatchObject({ status: 'failed' })
      expect(await look(view.id)).toMatchObject({ status: 'unknown', revertible: false, outcome: { error: { changed: 'unknown' } } })
      expect((await facts())[0]).toContain('UNKNOWN whether it was written')
      await expect(click(proposal.id)).rejects.toMatchObject({ status: 409 })
      expect((await office.sync()).call).toBeNull()
    })
  })

  describe('a model somebody worked on meanwhile', () => {
    it('applies days later when only other elements changed', async () => {
      await open()
      const { proposal } = await ask(fire([W1]))
      await execute(ANNA, sql`UPDATE cad_changes SET created_at = now() - interval '5 days'`)
      Object.assign(program.elements.get(W2)?.properties ?? {}, { [FIRE]: 'EI 30' })
      expect(await click(proposal.id)).toMatchObject({ status: 'applied' })
    })

    it('writes nothing when its own elements changed, says which, and can be worked out again', async () => {
      await open()
      const { view, proposal } = await ask(fire([W1, W2]))
      Object.assign(program.elements.get(W2)?.properties ?? {}, { [FIRE]: 'EI 30' })
      expect(await click(proposal.id)).toMatchObject({ status: 'failed' })
      expect(await look(view.id)).toMatchObject({ status: 'refused', outcome: { conflicts: [{ elementId: 'W-2', seen: 'EI 60', now: 'EI 30' }] } })
      expect([fireOf(W1), fireOf(W2)]).toEqual(['EI 60', 'EI 30'])
      expect((await applied(fire([W1, W2]))).status).toBe('applied')
    })
  })

  describe('who decides', () => {
    it('lets no colleague apply or dismiss a change on Anna’s machine', async () => {
      await open()
      const { view, proposal } = await ask(fire([W1]))
      const refusal = { status: 403, details: { reason: 'proposal-asker-decides' } }
      await expect(click(proposal.id, undefined, BEN)).rejects.toMatchObject(refusal)
      await expect(dismiss(proposal.id, BEN)).rejects.toMatchObject(refusal)
      expect(await card(proposal.id, BEN)).toMatchObject({ canDecide: false })
      for (const decide of [changing.applyChange, changing.revertChange, changing.getChange]) {
        await expect(decide(BEN, projectId, view.id)).rejects.toMatchObject({ status: 404 })
      }
      expect(await click(proposal.id)).toMatchObject({ status: 'applied' })
    })

    it('writes nothing for somebody who lost the right to edit, and keeps the card open', async () => {
      await open()
      const { view } = await ask(fire([W1]))
      mayEdit.mockReturnValue(false)
      await expect(changing.applyChange(ANNA, projectId, view.id)).rejects.toMatchObject({ status: 403 })
      expect(program.writes).toHaveLength(0)
      expect((await look(view.id)).status).toBe('previewed')
    })

    it('never lets the agent apply or take back', async () => {
      await open()
      const { view } = await ask(fire([W1]))
      const byAgent = (run: () => Promise<unknown>) => acting.runAsActingSession(ANNA, run, 'agent', {})
      await expect(byAgent(() => changing.applyChange(ANNA, projectId, view.id))).rejects.toMatchObject({ code: 'PERSON_DECISION_REQUIRED' })
      await expect(byAgent(() => revert(view.id))).rejects.toMatchObject({ code: 'PERSON_DECISION_REQUIRED' })
    })

    it('closes a dismissed change for good', async () => {
      await open()
      const { view, proposal } = await ask(fire([W1]))
      expect(await dismiss(proposal.id)).toMatchObject({ status: 'dismissed' })
      expect(await look(view.id)).toMatchObject({ status: 'dismissed' })
      await expect(changing.applyChange(ANNA, projectId, view.id)).rejects.toMatchObject({ details: { reason: 'dismissed' } })
      expect((await facts())[0]).toContain('dismissed by the person')
    })
  })

  describe('taking it back', () => {
    it('gives properties their former values in one undo step, without another approval', async () => {
      await open()
      const view = await applied(fire([W1, W2]))
      const back = await revert(view.id)
      expect(back).toMatchObject({ status: 'applied', revertOf: view.id, revertible: false, title: `↩ ${view.title}` })
      expect([fireOf(W1), fireOf(W2)]).toEqual(['EI 60', 'EI 60'])
      expect(program.undoSteps).toHaveLength(2)
      expect(await look(view.id)).toMatchObject({ status: 'applied', revertible: false, revertedBy: back.id })
      expect((await facts())[0]).toContain('TAKEN BACK by the person')
    })

    it('leaves alone what the person had left out', async () => {
      await open()
      const { view, proposal } = await ask(fire([W1, W2]))
      await click(proposal.id, [W2])
      Object.assign(program.elements.get(W2)?.properties ?? {}, { [FIRE]: 'EI 30' })
      expect(await revert(view.id)).toMatchObject({ status: 'applied' })
      expect([fireOf(W1), fireOf(W2)]).toEqual(['EI 60', 'EI 30'])
    })

    it('does not overwrite what somebody edited after it', async () => {
      await open()
      const properties = await applied(fire([W1]))
      Object.assign(program.elements.get(W1)?.properties ?? {}, { [FIRE]: 'EI 30' })
      await expect(revert(properties.id)).rejects.toMatchObject({ details: { reason: 'drift', conflicts: [{ elementId: 'W-1', seen: 'EI 90', now: 'EI 30' }] } })
      expect(fireOf(W1)).toBe('EI 30')
      expect((await look(properties.id)).revertible).toBe(true)
    })

    it('runs when the person accepts the agent’s proposal to take it back', async () => {
      await open()
      const view = await applied(fire([W1]))
      const proposal = await propose('cad-change-revert', view.id)
      expect(await click(proposal.id)).toMatchObject({ status: 'applied' })
      expect(fireOf(W1)).toBe('EI 60')
    })

    describe('with the same project open in two windows', () => {
      const other = () => {
        const second = new FakeProgram()
        second.undoesByName = true
        for (const [guid, element] of program.elements) second.add(guid, structuredClone(element))
        return second
      }
      beforeEach(() => { program.undoesByName = true })

      it('works in the one the person used last, whichever reported last', async () => {
        const second = other()
        const here = await open()
        const there = await open(KEY, 'Haus', () => second)
        for (const [used, idle, its] of [[here, there, program], [there, here, second], [here, there, program]] as const) {
          await used.select(its === second ? W2 : W1)
          await used.select(W3)
          await idle.sync()
          const asked = its.asked.length
          await inTurn(() => changing.previewChange(ANNA, projectId, fire([W1], `EI ${asked}`)))
          expect(its.asked.length).toBeGreaterThan(asked)
        }
      })

      it('takes a change back in the one it was applied in', async () => {
        const second = other()
        const here = await open()
        const there = await open(KEY, 'Haus', () => second)
        await here.select(W1)
        const view = await applied(fire([W1]))
        await there.select(W2)
        expect(await revert(view.id)).toMatchObject({ status: 'applied', revertOf: view.id })
        expect(fireOf(W1)).toBe('EI 60')
        expect(program.asked.at(-1)).toMatchObject({ kind: 'undo', input: { trail: expect.not.objectContaining({ appliedIn: expect.anything() }) } })
        expect(second.asked).toEqual([])
      })
    })

    describe('by the undo of the program itself', () => {
      const removal = (guid: string) => ({ title: 'Abbruch', properties: [], steps: [{ command: 'elements_delete_elements', params: { elements: [{ elementId: { guid } }] } }], cautions: [], leftOut: [], replaces: [], numbering: [], sets: [] })
      beforeEach(() => { program.undoesByName = true })

      it('brings back even what was deleted, and writes nothing of its own', async () => {
        await open()
        const view = await applied(removal(W1))
        expect(view).toMatchObject({ revertible: true, takeBack: 'whole', stays: [] })
        const back = await revert(view.id)
        expect(back).toMatchObject({ status: 'applied', revertOf: view.id, title: '↩ Abbruch' })
        expect(program.elements.has(W1)).toBe(true)
        expect(program.writes).toHaveLength(1)
        expect(await look(view.id)).toMatchObject({ revertible: false, revertedBy: back.id })
        expect((await facts())[0]).toContain('TAKEN BACK by the person')
      })

      it('undoes nothing once the model was worked on since, and names what was changed', async () => {
        await open()
        const view = await applied(removal(W1))
        program.somebodyElseDoes('Wand verschieben')
        program.editedSince = [W1]
        await expect(revert(view.id)).rejects.toMatchObject({ status: 409, message: expect.stringContaining('Changed since: W-1'), details: { reason: 'not_last', elements: [W1] } })
        expect(program.undoSteps).toHaveLength(2)
        expect(await look(view.id)).toMatchObject({ status: 'applied', revertedBy: null })
      })

      it('never says it was taken back when the elements read otherwise', async () => {
        await open()
        const view = await applied(removal(W1))
        program.staysOtherwise = [W1]
        await expect(revert(view.id)).rejects.toMatchObject({ details: { reason: 'not_as_before', elements: [W1] } })
        expect((await look(view.id)).revertedBy).toBeNull()
        expect((await facts())[0]).toContain('UNKNOWN')
      })
    })
  })
})
