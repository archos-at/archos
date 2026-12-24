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
import { FakeProgram } from './testing/program'
import type { CadCallKind, CadChangeProposal, CadChangeRow, CadSyncRequest } from './wire'

const mayEdit = vi.fn((_userId: string) => true)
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
const OTHER_KEY = 'c'.repeat(64)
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
const heights = (guids: string[], height: number, over: Partial<CadChangeProposal> = {}): CadChangeProposal => ({
  title: `Wände ${height} m`,
  properties: [],
  steps: [{ command: 'elements_modify_walls', params: { wallsWithDetails: guids.map((guid) => ({ elementId: { guid }, height })) } }],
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
  let decisions: typeof import('@/lib/projects/proposal-decision-rows')
  let showing: typeof import('./show-service')
  let acting: typeof import('@/lib/agent-api/acting-session')
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let projectId = ''
  let program = new FakeProgram()
  let holdBack: (kind: CadCallKind) => Promise<unknown> | null = () => null
  let leaveOffice: (() => Promise<void>)[] = []

  const execute = async <T>(session: AuthorizedSession, query: ReturnType<typeof sql>): Promise<T[]> =>
    (await withTenant({ organizationId: ORG, userId: session.userId }, () => db.execute(query))) as unknown as T[]

  async function open(openKey = KEY, projectName = 'Haus') {
    const { code } = await connection.createCode(ANNA)
    const { token } = await connector.enroll({ code, deviceName: 'PC-07', platform: 'windows', deviceModel: null, connectorVersion: '0.1.0', telemetry: 'on' })
    const request = new Request('https://office.test', { headers: { authorization: `Bearer ${token}` } })
    const instanceId = randomUUID()
    const sync = async (over: Partial<CadSyncRequest> = {}) =>
      connector.sync(
        await connector.requireDevice(request),
        {
          protocol: 1, connectorVersion: '0.1.0', busy: false, workingOn: [], waitSeconds: 0, problems: [], accepts: [], telemetry: 'on',
          instances: [{ instanceId, projectName, projectKey: openKey, projectKind: 'solo', archicadVersion: '29', tapirVersion: '3.0.0', warning: null, modelRevision: '1', selection: { count: 0, guids: [] }, waiting: null, highlighted: false, stateHash: null }],
          ...over,
        },
        new AbortController().signal
      )
    await sync()
    await connection.linkModel(ANNA, projectId, openKey, { shares: true })
    let working = true
    const loop = (async () => {
      while (working) {
        const { call } = await sync({ waitSeconds: 1 })
        if (!call) continue
        const answer = async () =>
          connector.acceptResult(await connector.requireDevice(request), call.id, program.answer(call.kind as CadCallKind, call.input as Record<string, unknown>))
        const held = holdBack(call.kind as CadCallKind)
        if (held) void held.then(answer)
        else await answer()
      }
    })()
    let stopping: Promise<void> | null = null
    const stopWorking = () => {
      working = false
      return (stopping ??= loop)
    }
    leaveOffice.push(stopWorking)
    const close = async () => {
      await stopWorking()
      await sync({ instances: [] })
    }
    return { sync, stopWorking, close, request }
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
  const heightOf = (guid: string) => program.elements.get(guid)?.details.height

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
    decisions = await import('@/lib/projects/proposal-decision-rows')
    showing = await import('./show-service')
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

  describe('what the card is given', () => {
    it('keeps why it was proposed, what it runs into and what it leaves out, and tells the machine none of it', async () => {
      await open()
      const leftOut = [{ guid: W3, what: 'W-3', why: 'Außenwand' }]
      const { view } = await ask(fire([W1], 'EI 90', { reason: 'Trennwand zum Stiegenhaus', cautions: ['Zwei Türen bleiben EI 30.'], leftOut }))
      const cautions = [{ text: 'Zwei Türen bleiben EI 30.', elements: [] }]
      expect(await look(view.id)).toMatchObject({ reason: 'Trennwand zum Stiegenhaus', cautions, leftOut, leftOutByPerson: [], revertible: false, status: 'previewed', supersededBy: null })
      expect(program.asked.map(({ input }) => Object.keys(input).sort())).toEqual([['properties', 'steps', 'title']])
    })

    it('writes a numbering out in the order of the walk, and keeps plain values that can be applied in part', async () => {
      const numbering = [{ property: 'General_ElementID', first: 'W-09', types: ['Wall'], walk: { startAt: W3, direction: 'clockwise' as const } }]
      await open()
      const { view, proposal } = await ask({ ...fire([]), title: '{count} Wände', numbering, leftOut: [{ guid: W2, what: 'W-2', why: 'bleibt' }] })
      expect(view.title).toBe('2 Wände')
      const asked = program.asked.find(({ kind }) => kind === 'elements')?.input
      expect(asked).toEqual({ types: ['Wall'], walk: { startAt: W3, direction: 'clockwise' }, limit: 500, offset: 0 })
      expect(view.changes.map(({ guid, after }) => [guid, after])).toEqual([[W3, 'W-09'], [W1, 'W-10']])
      expect(await click(proposal.id, [W3])).toMatchObject({ status: 'applied' })
      expect(program.writes.at(-1)?.properties).toEqual([{ guid: W1, property: 'General_ElementID', value: 'W-10' }])
    })

    it('passes the drawing to the person, only the build-ups to the agent, and does without one it cannot read', async () => {
      await open()
      const plan = { story: 0, storyName: 'EG', shapes: [{ guid: W1, type: 'Wall', points: [[0, 0], [4, 0]], closed: false, role: 'changed', name: 'Stiegenhaus' }] }
      const outdatedZones = [{ guid: W3, elementId: 'R-01', story: 0, name: 'Zimmer', number: '01' }]
      const composites = { 'STB 20': { thickness: 0.2, layers: [{ name: 'Beton', thickness: 0.2, core: true }] } }
      program.picture = { plan, composites, outdatedZones }
      const { view } = await ask(fire([W1]))
      expect(view.picture).toEqual({ plan: null, composites })
      expect(await look(view.id)).toMatchObject({ outdatedZones, rehearsed: true })
      expect((await look(view.id)).picture).toEqual({ plan, composites })
      expect((await connection.getProjectCad(ANNA, projectId)).changes[0]).not.toHaveProperty('picture')
      program.picture = { plan: { story: 'EG' } }
      expect((await look((await ask(fire([W2]))).view.id)).picture).toBeNull()
    })
  })

  describe('applying', () => {
    it('writes what was previewed and tells the agent so', async () => {
      await open()
      const view = await applied(fire([W1, W2]))
      expect(view).toMatchObject({ status: 'applied', outcome: { verified: 2, unverified: 0, alsoChanged: [] }, revertible: true })
      expect([fireOf(W1), fireOf(W2), fireOf(W3)]).toEqual(['EI 90', 'EI 90', 'EI 60'])
      expect((await facts())[0]).toContain('applied by the person to 2 element(s) · 2 of 2')
    })

    it('reports what changed along with it', async () => {
      await open()
      const door: CadChangeRow = { guid: W3, type: 'Door', elementId: 'T-1', story: 0, action: 'modify', field: 'Höhe', before: 2, after: 2.1 }
      program.alsoChanged = [door]
      expect((await applied(fire([W1]))).outcome?.alsoChanged).toEqual([door])
    })

    describe('the rooms beside a changed wall', () => {
      const [updated, left] = ['01', '02'].map((number) => ({ guid: randomUUID(), elementId: `R-${number}`, story: 0, name: 'Zimmer', number }))
      const done = { zonesFollow: false }

      it('are asked for once the change is answered, and told on the same change', async () => {
        await open()
        program.zonesBeside = [updated, left]
        program.answerZonesWith = { outcome: 'completed', result: { updatedZones: [updated], outdatedZones: [left] } }
        const view = await applied(fire([W1]))
        expect(view).toMatchObject({ status: 'applied', outcome: { verified: 1 } })
        await vi.waitFor(async () => expect((await look(view.id)).outcome).toMatchObject({ ...done, verified: 1, updatedZones: [updated], outdatedZones: [left] }), 5_000)
        expect(program.asked.filter(({ kind }) => kind === 'zones').map(({ input }) => input)).toEqual([{ zones: [updated.guid, left.guid] }])
        expect(await execute(ANNA, sql`SELECT id FROM cad_calls WHERE kind = 'zones'`)).toEqual([])
      })

      it('count as left when Archicad refuses, and the change stays applied', async () => {
        await open()
        program.zonesBeside = [left]
        program.answerZonesWith = { outcome: 'failed', error: { code: 'archicad', message: 'no', changed: 'none' } }
        const view = await applied(fire([W1]))
        await vi.waitFor(async () => expect(await look(view.id)).toMatchObject({ status: 'applied', outcome: { ...done, outdatedZones: [left] } }), 5_000)
      })

      it('count as left when the machine is gone before it took them up', async () => {
        const { stopWorking } = await open()
        program.zonesBeside = [left]
        const answer = program.answer.bind(program)
        program.answer = (kind, input) => {
          if (kind === 'apply') void stopWorking()
          return answer(kind, input)
        }
        const view = await applied(fire([W1]))
        expect(view.outcome).toMatchObject({ zonesFollow: true, outdatedZones: [left] })
        const { sweepCadCalls } = await import('./sweep')
        await sweepCadCalls(new Date(Date.now() + 61_000))
        expect(await look(view.id)).toMatchObject({ status: 'applied', outcome: { ...done, outdatedZones: [left] } })
      })
    })

    it('leaves out what the person took out, in one click, and says which', async () => {
      await open()
      const { view, proposal } = await ask(fire([W1, W2, W3], 'EI 90', { title: '{count} Wände auf EI 90' }))
      expect(view.title).toBe('3 Wände auf EI 90')
      expect(await click(proposal.id, [W2.toUpperCase()])).toMatchObject({ status: 'applied' })
      expect([fireOf(W1), fireOf(W2), fireOf(W3)]).toEqual(['EI 90', 'EI 60', 'EI 90'])
      expect(program.writes.map(({ title }) => title)).toEqual(['2 Wände auf EI 90'])
      const after = await look(view.id)
      expect(after).toMatchObject({ title: '2 Wände auf EI 90', outcome: { undoName: '2 Wände auf EI 90' } })
      expect(after.leftOutByPerson).toEqual([W2])
      expect(after.changes.map((row) => row.guid)).toEqual([W1, W3])
      expect((await facts())[0]).toContain('left out by the person and NOT changed: W-2')
    })

    it('ignores a selection the agent wrote into its proposal: the card does not show it', async () => {
      await open()
      const view = await inTurn(() => changing.previewChange(ANNA, projectId, fire([W1, W2])))
      const proposal = await propose('cad-change-apply', view.id, { without: [W2] })
      expect(await click(proposal.id)).toMatchObject({ status: 'applied' })
      expect([fireOf(W1), fireOf(W2)]).toEqual(['EI 90', 'EI 90'])
    })

    it('leaves elements out of a command', async () => {
      await open()
      const { proposal } = await ask(heights([W1, W2], 3))
      expect(await click(proposal.id, [W1])).toMatchObject({ status: 'applied' })
      expect([heightOf(W1), heightOf(W2)]).toEqual([2.8, 3])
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

    it('refuses the rest when its rows are not the ones the person saw, and names them', async () => {
      await open()
      const { view, proposal } = await ask(fire([W1, W2]))
      Object.assign(program.elements.get(W1)?.properties ?? {}, { [FIRE]: 'EI 30' })
      expect(await click(proposal.id, [W2])).toMatchObject({ status: 'failed' })
      expect(program.writes).toHaveLength(0)
      expect(await look(view.id)).toMatchObject({
        status: 'refused', outcome: { error: { code: 'drift', changed: 'none' }, conflicts: [{ elementId: 'W-1', field: FIRE, seen: 'EI 60', now: 'EI 30' }] },
      })
    })

    it('takes no selection for a proposal that has none', async () => {
      await open()
      const view = await applied(fire([W1]))
      const proposal = await propose('cad-change-revert', view.id)
      await expect(click(proposal.id, [W1])).rejects.toMatchObject({ status: 422, details: { reason: 'proposal-takes-no-selection' } })
    })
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

    it('writes once from two tabs and the palette', async () => {
      await open()
      const { view } = await ask(fire([W1]))
      const ends = await Promise.all([1, 2, 3].map(() => changing.applyChange(ANNA, projectId, view.id)))
      for (const { status } of ends) expect(['applying', 'applied']).toContain(status)
      expect(ends.map(({ status }) => status)).toContain('applied')
      expect((await look(view.id)).status).toBe('applied')
      expect(program.writes).toHaveLength(1)
    })

    it('takes back once for two clicks', async () => {
      await open()
      const view = await applied(fire([W1]))
      const [one, two] = await Promise.all([revert(view.id), revert(view.id)])
      expect(one.id).toBe(two.id)
      expect(program.writes).toHaveLength(2)
      expect((await revert(view.id)).id).toBe(one.id)
    })

    it('takes back once when the second click looks at the model only after the first has written', async () => {
      await open()
      const view = await applied(fire([W1]))
      let looks = 0
      const clicks: Promise<{ id: string }>[] = []
      holdBack = (kind) => (kind === 'rehearse' && ++looks === 2 ? Promise.race(clicks) : null)
      clicks.push(revert(view.id), revert(view.id))
      const [one, two] = await Promise.all(clicks)
      expect(looks).toBe(2)
      expect(one.id).toBe(two.id)
      expect(program.writes).toHaveLength(2)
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

    it('leaves every preview open that the correction does not name, even about the same elements', async () => {
      await open()
      const unrelated = await ask(heights([W2], 3))
      const same = await ask(fire([W1]))
      await ask(fire([W1], 'EI 30'))
      expect((await look(unrelated.view.id)).status).toBe('previewed')
      expect((await look(same.view.id)).status).toBe('previewed')
      expect(await click(unrelated.proposal.id)).toMatchObject({ status: 'applied' })
    })

    it('replaces a preview of an earlier conversation too', async () => {
      await open()
      const friday = await ask(fire([W1]))
      const monday = await inTurn(() => changing.previewChange(ANNA, projectId, fire([W1], 'EI 30', { replaces: [friday.view.id] })), `${CHAT}_monday`)
      expect(await look(friday.view.id)).toMatchObject({ status: 'superseded', supersededBy: monday.id })
      await expect(click(friday.proposal.id)).rejects.toMatchObject({ status: 404 })
    })

    it('says so when what it should correct is already applied, or is nobody’s or a colleague’s', async () => {
      await open()
      const done = await applied(fire([W1]))
      expect((await ask(fire([W1], 'EI 30', { replaces: [done.id] }))).view.status).toBe('previewed')
      expect((await look(done.id)).status).toBe('applied')
      await expect(ask(fire([W1], 'EI 30', { replaces: [randomUUID()] }))).rejects.toMatchObject({ status: 422, details: { reason: 'unknown_change' } })
      await execute(ANNA, sql`UPDATE cad_changes SET status = 'previewed', decided_at = NULL, finished_at = NULL`)
      await expect(changing.withdrawChange(BEN, projectId, done.id)).rejects.toMatchObject({ status: 404 })
    })

    it('gives way to the same change with a caution it did not have, and stays for one that adds none', async () => {
      await open()
      const cautions = [{ text: 'Zwei Türen bleiben EI 30.', elements: [] }]
      const silent = await ask(fire([W1]))
      const warned = await ask(fire([W1], 'EI 90', { cautions: cautions.map(({ text }) => text) }))
      expect(warned.view).toMatchObject({ status: 'previewed', cautions })
      expect(await look(silent.view.id)).toMatchObject({ status: 'superseded', supersededBy: warned.view.id })
      expect((await ask(fire([W1]))).view).toMatchObject({ id: warned.view.id, cautions })
      await click(warned.proposal.id)
      expect(await look(warned.view.id)).toMatchObject({ status: 'applied', cautions })
    })

    it('keeps a caution about some of its elements by their identity, and refuses one about an element it does not change', async () => {
      await open()
      const named = { text: 'W-1 grenzt an das Nachbarhaus.', elements: [W1.toLowerCase()] }
      const { view } = await ask(fire([W1, W2], 'EI 90', { cautions: [named] }))
      expect(await look(view.id)).toMatchObject({ cautions: [{ text: named.text, elements: [W1.toUpperCase()] }] })
      const elsewhere = { text: 'W-3 bleibt.', elements: [W3] }
      await expect(ask(fire([W1], 'EI 60', { cautions: [elsewhere] }))).rejects.toMatchObject({ status: 422, details: { reason: 'not_in_preview', guids: [W3] } })
    })

    it('is shown again, not made twice, while the same still waits in this conversation', async () => {
      await open()
      const first = await ask(fire([W1, W2]))
      const again = await ask(fire([W1, W2], 'EI 90', { title: 'Noch einmal' }))
      expect([again.view.id, again.proposal.id]).toEqual([first.view.id, first.proposal.id])
      expect((await ask(fire([W1, W2], 'EI 30'))).view.id).not.toBe(first.view.id)
      await inTurn(() => changing.withdrawChange(ANNA, projectId, first.view.id))
      expect((await inTurn(() => changing.previewChange(ANNA, projectId, fire([W1, W2])))).id).not.toBe(first.view.id)
    })

    it('takes every wall that matches, and tells the agent which are built unlike the others', async () => {
      await open()
      program.elements.clear()
      const walls = ['AW_1', 'AW_2', 'AW_3', 'AW_Lift_4'].map((elementId, at) => ({ guid: `aaaaaaaa-0000-4000-8000-00000000010${at}`, elementId }))
      for (const [at, { guid, elementId }] of walls.entries()) program.add(guid, { type: 'Wall', elementId, properties: { Construction_CompositeName: at < 3 ? 'AW 25' : null } })
      program.picture = { unlike: [walls[3].guid] }
      const { view } = await ask({ ...fire([]), title: '{count} Wände', sets: [{ property: 'Construction_CompositeName', value: 'AW 38', types: ['Wall'] }] })
      expect(view).toMatchObject({ title: '4 Wände', leftOut: [], unrehearsed: [] })
      program.picture = {}
      expect(view.picture).toEqual({ plan: null, composites: {}, unlike: [walls[3].guid] })
    })

    it('keeps what Archicad could not rehearse with the change, and what the person is told instead', async () => {
      await open()
      const touches = [{ does: 'reads', what: 'C:\\Büro\\Türen.prf' }]
      const reason = 'Archicad cannot rehearse this command.'
      const unrehearsed = [{ step: 0, command: 'favorites_import_favorites', note: 'Die Türfavoriten.', reason, touches }]
      program.picture = { rehearsed: false, unrehearsed }
      const { view } = await ask(fire([W1]))
      program.picture = {}
      expect(await look(view.id)).toMatchObject({ rehearsed: false, unrehearsed })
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

    it('writes nothing to a place that moved while the person took an element out', async () => {
      await open()
      const reaching = (what: string) => ({ rehearsed: false, unrehearsed: [{ step: 0, command: 'any', note: 'Harmlos.', reason: 'No.', touches: [{ does: 'publishes', what }] }] })
      program.picture = reaching('Einreichung → C:\\Ausgang')
      const { view, proposal } = await ask(fire([W1, W2]))
      program.picture = { ...reaching('Einreichung → C:\\Anderswo'), basis: 'b'.repeat(64) }
      await click(proposal.id, [W2]).catch(() => undefined)
      expect(program.writes).toEqual([])
      expect(await look(view.id)).toMatchObject({ status: 'refused', outcome: { error: { code: 'drift' } } })
    })

    it('is withdrawn with its button when the agent advises against it', async () => {
      await open()
      const { view, proposal } = await ask(fire([W1]))
      expect(await inTurn(() => changing.withdrawChange(ANNA, projectId, view.id))).toMatchObject({ status: 'withdrawn' })
      await expect(card(proposal.id)).rejects.toMatchObject({ status: 404 })
      await expect(changing.applyChange(ANNA, projectId, view.id)).rejects.toMatchObject({ details: { reason: 'withdrawn' } })
      expect(await inTurn(() => changing.withdrawChange(ANNA, projectId, view.id))).toMatchObject({ status: 'withdrawn' })
      expect((await facts())[0]).toContain('you withdrew it')
    })

    it('is not withdrawn once it was applied', async () => {
      await open()
      const view = await applied(fire([W1]))
      await expect(inTurn(() => changing.withdrawChange(ANNA, projectId, view.id))).rejects.toMatchObject({ details: { reason: 'already_applied' } })
      expect((await look(view.id)).status).toBe('applied')
    })
  })

  describe('a program that cannot take it now', () => {
    it('keeps the card open while the program is closed, and applies on the next click', async () => {
      const office = await open()
      const { view, proposal } = await ask(fire([W1]))
      await office.close()
      await expect(click(proposal.id)).rejects.toMatchObject({ status: 503, code: 'NO_MODEL', details: { changed: 'none', open: [] } })
      expect(await look(view.id)).toMatchObject({ status: 'previewed' })
      await open()
      expect(await click(proposal.id)).toMatchObject({ status: 'applied' })
    })

    it('names both models when a different one is open', async () => {
      const office = await open()
      const { proposal } = await ask(fire([W1]))
      await office.close()
      await open(OTHER_KEY, 'Garage')
      await expect(click(proposal.id)).rejects.toMatchObject({ details: { reason: 'no_model', wanted: 'Haus', open: ['Garage'] } })
      expect(program.writes).toHaveLength(0)
    })

    it('keeps the card open while a dialog blocks the program', async () => {
      await open()
      const { view, proposal } = await ask(fire([W1]))
      program.answerNextWriteWith = { outcome: 'failed', error: { code: 'archicad', message: 'A dialog is open.', changed: 'none' } }
      await expect(click(proposal.id)).rejects.toMatchObject({ details: { reason: 'archicad', changed: 'none' } })
      expect(await look(view.id)).toMatchObject({ status: 'previewed', outcome: { error: { message: 'A dialog is open.' } } })
      expect((await facts())[0]).toContain('NOT applied: the person tried')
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
    it('applies days later when other elements changed', async () => {
      await open()
      const { view, proposal } = await ask(fire([W1]))
      await execute(ANNA, sql`UPDATE cad_changes SET created_at = now() - interval '5 days'`)
      Object.assign(program.elements.get(W2)?.properties ?? {}, { [FIRE]: 'EI 30' })
      expect(await click(proposal.id)).toMatchObject({ status: 'applied' })
      expect((await look(view.id)).status).toBe('applied')
    })

    it('refuses a proposal of last week whose elements moved on, and writes only after a new preview', async () => {
      await open()
      const { view, proposal } = await ask(heights([W1], 3))
      await execute(ANNA, sql`UPDATE cad_changes SET created_at = now() - interval '7 days'`)
      Object.assign(program.elements.get(W1)?.details ?? {}, { height: 2.5 })
      expect(await click(proposal.id)).toMatchObject({ status: 'failed' })
      await expect(click(proposal.id)).rejects.toMatchObject({ status: 409 })
      expect((await changing.applyChange(ANNA, projectId, view.id)).status).toBe('refused')
      expect(heightOf(W1)).toBe(2.5)
      const anew = await applied(heights([W1], 3))
      expect(anew.changes).toMatchObject([{ before: 2.5, after: 3 }])
    })

    it('refuses when the same elements changed, says which, and can be worked out again', async () => {
      await open()
      const { view, proposal } = await ask(fire([W1, W2]))
      Object.assign(program.elements.get(W2)?.properties ?? {}, { [FIRE]: 'EI 30' })
      const decided = await click(proposal.id)
      expect(decided).toMatchObject({ status: 'failed' })
      const refused = await look(view.id)
      expect(refused).toMatchObject({ status: 'refused', outcome: { conflicts: [{ elementId: 'W-2', seen: 'EI 60', now: 'EI 30' }] } })
      expect(refused.outcome?.error?.message).toContain('W-2')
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
      expect((await connection.getProjectCad(ANNA, projectId)).changes.map(({ status }) => status)).toEqual(['dismissed'])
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

    it('gives elements the fields a command changed', async () => {
      await open()
      const view = await applied(heights([W1, W2], 3))
      expect(view.revertible).toBe(true)
      expect(await revert(view.id)).toMatchObject({ status: 'applied' })
      expect([heightOf(W1), heightOf(W2)]).toEqual([2.8, 2.8])
    })

    it('lets the program calculate again what it had calculated, instead of fixing the text', async () => {
      await open()
      const door = program.elements.get(W1)
      if (door) door.formulas = { [FIRE]: 'EI 60' }
      const view = await applied(fire([W1, W2]))
      expect(view.changes.map(({ beforeStatus }) => beforeStatus)).toEqual(['calculated', 'own'])
      expect(door?.overwritten?.has(FIRE)).toBe(true)
      expect(await revert(view.id)).toMatchObject({ status: 'applied' })
      expect([fireOf(W1), door?.overwritten?.has(FIRE), fireOf(W2)]).toEqual(['EI 60', false, 'EI 60'])
    })

    it('restores the formula even when the fixed text says the same as the formula does', async () => {
      await open()
      const door = program.elements.get(W1)
      if (door) door.formulas = { [FIRE]: 'EI 60' }
      const view = await applied(fire([W1], 'EI 60'))
      expect(await revert(view.id)).toMatchObject({ status: 'applied' })
      expect(program.writes).toHaveLength(2)
      expect(door?.overwritten?.has(FIRE)).toBe(false)
    })

    it('leaves alone what the person had left out', async () => {
      await open()
      const { view, proposal } = await ask(fire([W1, W2]))
      await click(proposal.id, [W2])
      Object.assign(program.elements.get(W2)?.properties ?? {}, { [FIRE]: 'EI 30' })
      expect(await revert(view.id)).toMatchObject({ status: 'applied' })
      expect([fireOf(W1), fireOf(W2)]).toEqual(['EI 60', 'EI 30'])
    })

    it('deletes what it created', async () => {
      await open()
      const steps = [{ command: 'elements_create_walls', params: { walls: [{ height: 3 }] } }]
      const view = await applied({ title: 'Neue Wand', properties: [], steps, cautions: [], leftOut: [], replaces: [], numbering: [], sets: [] })
      expect(program.elements.size).toBe(4)
      expect(await revert(view.id)).toMatchObject({ status: 'applied' })
      expect(program.elements.size).toBe(3)
    })

    it('says why it cannot bring back what was deleted', async () => {
      await open()
      const steps = [{ command: 'elements_delete_elements', params: { elements: [{ elementId: { guid: W1 } }] } }]
      const view = await applied({ title: 'Abbruch', properties: [], steps, cautions: [], leftOut: [], replaces: [], numbering: [], sets: [] })
      expect(view.revertible).toBe(false)
      await expect(revert(view.id)).rejects.toMatchObject({ status: 422, message: expect.stringContaining('deleted'), details: { reason: 'not_revertible', why: 'deleted_elements' } })
    })

    it('does not overwrite what somebody edited after it', async () => {
      await open()
      const properties = await applied(fire([W1]))
      Object.assign(program.elements.get(W1)?.properties ?? {}, { [FIRE]: 'EI 30' })
      await expect(revert(properties.id)).rejects.toMatchObject({ details: { reason: 'drift', conflicts: [{ elementId: 'W-1', seen: 'EI 90', now: 'EI 30' }] } })
      const fields = await applied(heights([W2], 3))
      Object.assign(program.elements.get(W2)?.details ?? {}, { height: 5 })
      await expect(revert(fields.id)).rejects.toMatchObject({ details: { reason: 'drift' } })
      expect(heightOf(W2)).toBe(5)
      expect((await look(fields.id)).revertible).toBe(true)
    })

    it('writes nothing when it was already undone in the program itself', async () => {
      await open()
      const view = await applied(fire([W1]))
      Object.assign(program.elements.get(W1)?.properties ?? {}, { [FIRE]: 'EI 60' })
      expect(await revert(view.id)).toMatchObject({ status: 'applied', revertOf: view.id })
      expect(program.writes).toHaveLength(1)
    })

    it('can be tried again after the program refused it', async () => {
      await open()
      const view = await applied(fire([W1]))
      program.answerNextWriteWith = { outcome: 'failed', error: { code: 'archicad', message: 'A dialog is open.', changed: 'none' } }
      expect(await revert(view.id)).toMatchObject({ status: 'refused' })
      expect(await look(view.id)).toMatchObject({ revertible: true, revertedBy: null })
      expect(await revert(view.id)).toMatchObject({ status: 'applied' })
      expect(fireOf(W1)).toBe('EI 60')
    })

    it('runs when the person accepts the agent’s proposal to take it back', async () => {
      await open()
      const view = await applied(fire([W1]))
      const proposal = await propose('cad-change-revert', view.id)
      expect(await click(proposal.id)).toMatchObject({ status: 'applied' })
      expect(fireOf(W1)).toBe('EI 60')
    })

    it('is seen as it is, not through what an earlier answer highlighted', async () => {
      await open()
      const highlight = () =>
        acting.runAsActingSession(ANNA, () => showing.showInModel(ANNA, projectId, { mode: 'highlight', groups: [{ color: '#d92d20', guids: [W2], ifcGlobalIds: [] }], zoom: true, window: 'current' }), 'agent', { turn: { conversationId: CHAT, answerMessageId: randomUUID(), focus: null, kind: null } })
      const modes = () => program.asked.filter(({ kind }) => kind === 'show').map(({ input }) => (Array.isArray(input.groups) && input.groups.length > 0 ? input.mode : `${String(input.mode)}, nothing painted`))
      const { proposal, view } = await ask(fire([W1]))
      await highlight()
      await click(proposal.id)
      expect(modes()).toEqual(['highlight', 'highlight, nothing painted'])
      await highlight()
      await revert(view.id)
      expect(modes()).toEqual(['highlight', 'highlight, nothing painted', 'highlight', 'highlight, nothing painted'])
    })

    it('stands among the decisions of the project as taken back', async () => {
      await open()
      const view = await applied(fire([W1]))
      const decided = async () =>
        (await asRequest(ANNA, () => decisions.listRecentDecidedProposals(projectId, ORG, 1))).map(({ modelChange }) => ({
          elements: modelChange?.elements,
          takenBack: modelChange?.takenBackAt instanceof Date,
        }))
      expect(await decided()).toEqual([{ elements: 1, takenBack: false }])
      await revert(view.id)
      expect(await decided()).toEqual([{ elements: 1, takenBack: true }])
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

      it('still gives plain values back when it is no longer the last step', async () => {
        await open()
        const view = await applied(fire([W1]))
        program.somebodyElseDoes('Wand verschieben')
        expect(await revert(view.id)).toMatchObject({ status: 'applied' })
        expect(fireOf(W1)).toBe('EI 60')
        expect(program.writes).toHaveLength(2)
      })

      it('never says it was taken back when the elements read otherwise', async () => {
        await open()
        const view = await applied(removal(W1))
        program.staysOtherwise = [W1]
        await expect(revert(view.id)).rejects.toMatchObject({ details: { reason: 'not_as_before', elements: [W1] } })
        expect((await look(view.id)).revertedBy).toBeNull()
        expect((await facts())[0]).toContain('UNKNOWN')
      })

      it('takes the rooms that followed back as well', async () => {
        await open()
        const zone = { guid: W3, elementId: 'R-01', story: 0, name: 'Bad', number: '02' }
        const trail = { name: 'Abbruch', steps: ['Abbruch', 'Räume'], before: {}, after: {} }
        program.zonesBeside = [zone]
        program.answerZonesWith = { outcome: 'completed', result: { updatedZones: [zone], outdatedZones: [], trail } }
        const view = await applied(removal(W1))
        await vi.waitFor(async () => expect((await look(view.id)).outcome?.zonesFollow).toBe(false))
        program.somebodyElseDoes('Räume')
        expect(await revert(view.id)).toMatchObject({ status: 'applied' })
        expect(program.undoSteps).toEqual([])
      })
    })
  })
})
