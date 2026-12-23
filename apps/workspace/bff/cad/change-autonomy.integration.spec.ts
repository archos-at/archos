/**
 * @vitest-environment node
 *
 * A change to the open model on the person's standing yes, through the agent's own door, against a REAL Postgres:
 *
 *   scripts/rls-test-db.sh --only bff/cad/change-autonomy.integration.spec.ts
 */

import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentPrincipal } from '@/lib/agent-api/principal'
import type { AuthorizedSession } from '@/lib/auth/types'
import { ownTurn } from '@/lib/autonomy/testing/own-turn'
import type { DecisionFacts } from '@/lib/autonomy/wire'
import { FakeProgram } from './testing/program'
import type { CadCallKind, CadChangeProposal, CadChangeRow, CadSyncRequest } from './wire'

vi.mock('@/lib/authz/projects', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/authz/projects')>()),
  requireProjectAccess: vi.fn(async () => ({ role: 'project-editor' })),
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
vi.mock('@/lib/agent-api/read-gate', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/agent-api/read-gate')>()),
  readGateFor: () => ({ beforeRead: async () => null, afterRead: async () => null, mayHandOnLink: async () => true }),
}))
vi.mock('@/lib/auth/pinned-session', async (importOriginal) => ({ ...(await importOriginal<object>()), membershipNow: vi.fn(async () => 'member') }))
vi.mock('@/lib/sharing/directory', () => ({ loadOrganizationDirectory: vi.fn(async () => new Map()) }))
const audited = vi.hoisted(() => vi.fn())
vi.mock('@/lib/audit/after-commit', () => ({ recordAuditEventAfterCommit: audited }))
vi.mock('@/lib/audit/service', async (importOriginal) => ({ ...(await importOriginal<object>()), recordAuditEvent: audited }))
const waitingToldOf = vi.hoisted(() => vi.fn(async () => undefined))
vi.mock('@/lib/proposals/attention', () => ({ onProposalCreated: waitingToldOf, onProposalDecided: vi.fn(async () => undefined) }))

const url = process.env.TEST_DATABASE_URL
const STAMP = Date.now()
const ORG = `org_cadauto_${STAMP}`
const KEY = 'b'.repeat(64)
const FIRE = 'Brandschutz/Feuerwiderstand'
const [W1, W2, W3] = [1, 2, 3].map((n) => `bbbbbbbb-0000-4000-8000-00000000000${n}`)
const ANNA = {
  userId: 'user_cadauto_anna', organizationId: ORG, email: 'anna@example.test', name: null, accessToken: '', organizationMembershipId: 'om_anna',
  role: 'member', roles: ['member'], permissions: [], featureFlags: ['cad-connector'],
} as unknown as AuthorizedSession

type ProposedChange = Omit<CadChangeProposal, 'cautions' | 'leftOut' | 'replaces' | 'numbering' | 'sets' | 'properties' | 'steps'> & Partial<CadChangeProposal>
const fire = (guids: string[], value = 'EI 90'): ProposedChange => ({ title: `Feuerwiderstand ${value}`, properties: guids.map((guid) => ({ guid, property: FIRE, value })) as CadChangeProposal['properties'] })
const heights = (guids: string[], height: number): ProposedChange => ({
  title: `Wände ${height} m`,
  steps: [{ command: 'elements_modify_walls', params: { wallsWithDetails: guids.map((guid) => ({ elementId: { guid }, height })) } }],
})
const removal = (guids: string[]): ProposedChange => ({
  title: 'Wände entfernen',
  steps: [{ command: 'elements_delete_elements', params: { elements: guids.map((guid) => ({ elementId: { guid } })) } }],
})
const NEIGHBOUR: CadChangeRow = { guid: W3, type: 'Column', elementId: 'ST-1', story: 0, action: 'modify', field: 'Höhe', before: 2, after: 2.1 }

interface Row extends Record<string, unknown> {
  id: string
  status: string
  decision_source: string | null
  decision_facts: DecisionFacts | null
  decided_by: string | null
}

describe.skipIf(!url)('a change to the open model on the standing yes of its person, against Postgres', () => {
  let door: typeof import('@/lib/agent-api/discovery-call')
  let proposals: typeof import('@/lib/proposals/service')
  let standing: typeof import('@/lib/proposals/standing-yes')
  let modes: typeof import('@/lib/autonomy/service')
  let office: typeof import('@/lib/organizations/work-without-asking')
  let changing: typeof import('./change-service')
  let autonomy: typeof import('./change-autonomy')
  let decisions: typeof import('@/lib/projects/proposal-decision-rows')
  let connection: typeof import('./connection-service')
  let connector: typeof import('./connector-service')
  let acting: typeof import('@/lib/agent-api/acting-session')
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let projectId = ''
  let chat = ''
  let program = new FakeProgram()
  let holdBack: (kind: CadCallKind) => Promise<unknown> | null = () => null
  let leave: (() => Promise<void>)[] = []

  const asAnna = <T>(run: () => Promise<T>): Promise<T> => withTenant({ organizationId: ORG, userId: ANNA.userId }, run)
  const execute = async <T>(query: ReturnType<typeof sql>): Promise<T[]> => (await asAnna(async () => db.execute(query))) as unknown as T[]
  const request = () => new Request('https://office.test')
  const switchTo = (mode: 'ask' | 'report') => asAnna(() => modes.chooseWorkMode(ANNA, mode, request()))
  const officeAllows = (on: boolean) => asAnna(() => office.saveWorkWithoutAsking(ANNA, on, request()))

  const principal = (over: Partial<AgentPrincipal> = {}): AgentPrincipal => ownTurn(ANNA, chat, projectId, over)

  const wordsOf = (result: { content: unknown[] }) => result.content.map((part) => (part as { text?: string }).text ?? '').join('\n')
  const rows = () => execute<Row>(sql`SELECT * FROM proposed_changes ORDER BY created_at`)
  const lastRow = async () => (await rows()).at(-1) as Row

  async function preview(change: ProposedChange, over: Partial<AgentPrincipal> = {}) {
    const answer = await asAnna(() => door.callOperationTool({ principal: principal(over) }, { name: 'cad-change', input: { act: 'preview', id: projectId, ...change } }))
    return { said: wordsOf(answer), row: await lastRow() }
  }
  const click = (id: string) => asAnna(() => proposals.applyProposal(ANNA, id, request()))
  const modeNow = async () => (await asAnna(() => modes.workModeView(ANNA))).mode
  const decided = () => asAnna(() => decisions.listRecentDecidedProposals(projectId, ORG, 1))
  const card = (id: string) => asAnna(() => proposals.getProposal(ANNA, id))
  const fireOf = (guid: string) => program.elements.get(guid)?.properties[FIRE]
  const reasons = ({ decision_facts: facts }: Row) => facts?.asks.map(({ code }) => code)

  /** Filed while the person was still asked, so that a test can decide what happens next. */
  async function waiting(change: ProposedChange) {
    await switchTo('ask')
    const { row } = await preview(change)
    expect(row).toMatchObject({ status: 'proposed', decision_facts: null })
    const input = (await card(row.id)).payload as { input: { params: Record<string, string> } }
    await switchTo('report')
    return { id: row.id, changeId: input.input.params.changeId, weigh: () => asAnna(() => autonomy.changeStandsAlone.weigh(ANNA, input.input)) }
  }
  const run = async ({ id, weigh }: Awaited<ReturnType<typeof waiting>>) => {
    const weighed = await weigh()
    return asAnna(() => standing.runOnStandingYes(ANNA, id, autonomy.changeStandsAlone, weighed))
  }

  async function open() {
    const { code } = await connection.createCode(ANNA)
    const { token } = await connector.enroll({ code, deviceName: 'PC-07', platform: 'windows', deviceModel: null, connectorVersion: '0.1.0' })
    const from = new Request('https://office.test', { headers: { authorization: `Bearer ${token}` } })
    const instanceId = randomUUID()
    const sync = async () =>
      connector.sync(
        await connector.requireDevice(from),
        {
          protocol: 1, connectorVersion: '0.1.0', busy: false, workingOn: [], waitSeconds: 0, problems: [],
          instances: [{ instanceId, projectName: 'Haus', projectKey: KEY, projectKind: 'solo', archicadVersion: '29', tapirVersion: '3.0.0', warning: null, modelRevision: '1', selection: { count: 0, guids: [] }, highlighted: false, waiting: null, stateHash: null }],
        } as CadSyncRequest,
        new AbortController().signal
      )
    await sync()
    await connection.linkModel(ANNA, projectId, KEY)
    let working = true
    const loop = (async () => {
      while (working) {
        const { call } = await sync()
        if (!call) {
          await new Promise((resolve) => setTimeout(resolve, 20))
          continue
        }
        const answer = async () =>
          connector.acceptResult(await connector.requireDevice(from), call.id, program.answer(call.kind as CadCallKind, call.input as Record<string, unknown>))
        const held = holdBack(call.kind as CadCallKind)
        if (held) void held.then(answer)
        else await answer()
      }
    })()
    leave.push(() => {
      working = false
      return loop
    })
  }

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    vi.stubEnv('REDIS_URL', '')
    withTenant = (await import('@/lib/db/tenant-context')).withTenant
    db = (await import('@/lib/db')).getDb()
    door = await import('@/lib/agent-api/discovery-call')
    proposals = await import('@/lib/proposals/service')
    standing = await import('@/lib/proposals/standing-yes')
    modes = await import('@/lib/autonomy/service')
    office = await import('@/lib/organizations/work-without-asking')
    changing = await import('./change-service')
    autonomy = await import('./change-autonomy')
    decisions = await import('@/lib/projects/proposal-decision-rows')
    connection = await import('./connection-service')
    connector = await import('./connector-service')
    acting = await import('@/lib/agent-api/acting-session')
    await execute(sql`INSERT INTO organizations (workos_organization_id) VALUES (${ORG})`)
    const [project] = await execute<{ id: string }>(
      sql`INSERT INTO projects (organization_id, name, created_by, collection_name) VALUES (${ORG}, 'Lindengasse', ${ANNA.userId}, ${`c_${randomUUID()}`}) RETURNING id`
    )
    projectId = project.id
  })
  beforeEach(async () => {
    chat = `conv_cadauto_${randomUUID()}`
    await execute(sql`INSERT INTO conversations (id, organization_id, created_by, project_id, visibility) VALUES (${chat}, ${ORG}, ${ANNA.userId}, ${projectId}::uuid, 'private')`)
    await execute(sql`DELETE FROM proposed_changes`)
    for (const table of ['cad_devices', 'cad_changes', 'cad_calls']) await execute(sql.raw(`DELETE FROM ${table}`))
    await officeAllows(true)
    await switchTo('report')
    vi.clearAllMocks()
    program = new FakeProgram()
    program.picture = { takeBack: 'whole' }
    program.undoesByName = true
    holdBack = () => null
    for (const [at, guid] of [W1, W2, W3].entries()) {
      program.add(guid, { type: 'Wall', elementId: `W-${at + 1}`, properties: { [FIRE]: 'EI 60' }, details: { height: 2.8 } })
    }
    await open()
  })
  afterEach(async () => {
    await Promise.all(leave.map((stop) => stop().catch(() => undefined)))
    leave = []
  })
  afterAll(() => vi.unstubAllEnvs())

  describe('what is safe', () => {
    it('is done, read back, told as done and kept with who decided it and on which facts', async () => {
      const { said, row } = await preview(fire([W1, W2]))
      expect([fireOf(W1), fireOf(W2), fireOf(W3)]).toEqual(['EI 90', 'EI 90', 'EI 60'])
      expect(said).toContain('what was asked for is confirmed')
      expect(row).toMatchObject({ status: 'applied', decision_source: 'mode', decided_by: ANNA.userId })
      expect(row.decision_facts).toMatchObject({ asks: [], measured: 'as_announced', facts: { elements: 2, rehearsed: true, takeBack: 'whole', deleted: 0 } })
      expect(waitingToldOf).not.toHaveBeenCalled()
      expect(audited.mock.calls.map(([event]) => event).find(({ action }) => action === 'agent.proposal.decided')?.metadata).toMatchObject({ through: 'mode', measured: 'as_announced' })
      expect((await card(row.id)).decision).toMatchObject({ through: 'mode', running: false, canTakeBack: true })
    })

    it('waits as before while the person wants to be asked, and says nothing more', async () => {
      await switchTo('ask')
      const { said, row } = await preview(fire([W1]))
      expect(said).toContain('Waits for the person')
      expect(row).toMatchObject({ status: 'proposed', decision_source: null, decision_facts: null })
      expect(program.writes).toEqual([])
      expect(waitingToldOf).toHaveBeenCalledTimes(1)
    })

    it('goes back with one press, once, and stands on the card as taken back', async () => {
      const { row } = await preview(fire([W1]))
      const back = () => asAnna(() => standing.takeBackProposal(ANNA, row.id))
      expect((await back()).decision).toMatchObject({ takenBack: 'by_person', canTakeBack: false })
      expect(fireOf(W1)).toBe('EI 60')
      await expect(back()).rejects.toMatchObject({ status: 409 })
      expect([program.writes.length, program.undoSteps]).toEqual([1, []])
    })
  })

  describe('what has to ask', () => {
    const cases: [string, () => ProposedChange, string[]][] = [
      ['it deletes', () => removal([W1, W2]), ['deletes_elements']],
      ['a step nobody could try out', () => { program.picture = { takeBack: 'whole', unrehearsed: [{ step: 0, command: 'elements_modify_walls', note: 'Wände', reason: 'plan' }], rehearsed: false }; return fire([W1]) }, ['not_rehearsed']],
      ['a preview without a rehearsal', () => { program.picture = { takeBack: 'whole', rehearsed: false }; return fire([W1]) }, ['not_rehearsed']],
      ['a formula goes', () => { program.elements.get(W1)!.formulas = { [FIRE]: 'EI 60' }; return fire([W1]) }, ['overwrites_formulas']],
      ['it goes back only in part', () => { program.picture = { takeBack: 'partly' }; return fire([W1]) }, ['no_way_back']],
      ['the connector does not say whether it goes back', () => { program.picture = {}; return fire([W1]) }, ['no_way_back']],
      ['two at once', () => { program.picture = { takeBack: 'not' }; return removal([W1]) }, ['deletes_elements', 'no_way_back']],
    ]
    it.each(cases)('%s', async (_what, change, expected) => {
      const { said, row } = await preview(change())
      expect(program.writes).toEqual([])
      expect(row).toMatchObject({ status: 'proposed', decision_source: null })
      expect(reasons(row)).toEqual(expected)
      expect(said).toContain('Why it asks: ')
      expect((await card(row.id)).decision?.asks.map(({ code }) => code)).toEqual(expected)
      expect(waitingToldOf).toHaveBeenCalledTimes(1)
    })

    it.each<[string, () => Partial<AgentPrincipal>]>([
      ['an agent from outside asks in a conversation', () => ({ typedByPerson: undefined })],
      ['the turn was signed for another conversation', () => ({ decision: { ...principal().decision!, conversationId: 'conv_other' } })],
      ['the turn was signed for someone else', () => ({ decision: { ...principal().decision!, userId: 'user_other' } })],
      ['nobody signed the turn', () => ({ decision: null })],
      ['a task runs without the person', () => ({ runProposals: { left: 5 } as never })],
    ])('%s: the standing yes does not count, and nothing runs', async (_what, over) => {
      const { row } = await preview(fire([W1]), over())
      expect(row).toMatchObject({ status: 'proposed', decision_source: null, decision_facts: null })
      expect(program.writes).toEqual([])
    })
  })

  describe('what changes in between', () => {
    it('obeys the person who went back to asking after it was weighed', async () => {
      const change = await waiting(fire([W1]))
      const weighed = await change.weigh()
      expect(weighed.asks).toEqual([])
      await switchTo('ask')
      expect(await asAnna(() => standing.runOnStandingYes(ANNA, change.id, autonomy.changeStandsAlone, weighed))).toMatchObject({ status: 'proposed', decisionSource: null })
      expect(program.writes).toEqual([])
    })

    it('obeys the office that switched it off after it was weighed, and lets nobody switch it on again', async () => {
      const change = await waiting(fire([W1]))
      const weighed = await change.weigh()
      await officeAllows(false)
      expect(await asAnna(() => standing.runOnStandingYes(ANNA, change.id, autonomy.changeStandsAlone, weighed))).toMatchObject({ status: 'proposed', decisionSource: null })
      expect(program.writes).toEqual([])
      await expect(switchTo('report')).rejects.toMatchObject({ status: 403 })
      expect(await asAnna(() => modes.workModeView(ANNA))).toEqual({ mode: 'ask', allowed: false })
    })

    it('finishes and measures what already runs when the person goes back to asking, and asks from the next on', { timeout: 10_000 }, async () => {
      let release = () => {}
      const held = new Promise<void>((resolve) => (release = resolve))
      let started = () => {}
      const writing = new Promise<void>((resolve) => (started = resolve))
      holdBack = (kind) => (kind === 'apply' ? (started(), held) : null)
      const first = preview(fire([W1]))
      await writing
      expect((await card((await lastRow()).id)).decision).toMatchObject({ through: 'mode', running: true })
      await switchTo('ask')
      release()
      expect((await first).row).toMatchObject({ status: 'applied', decision_source: 'mode', decision_facts: { measured: 'as_announced' } })
      holdBack = () => null
      expect((await preview(fire([W2]))).row).toMatchObject({ status: 'proposed', decision_source: null })
    })

    it('writes nothing over a model that changed since the preview, and does not call that a miss', async () => {
      const change = await waiting(fire([W1]))
      program.elements.get(W1)!.details.height = 3.2
      await run(change)
      expect(fireOf(W1)).toBe('EI 60')
      expect(await lastRow()).toMatchObject({ status: 'failed', decision_facts: { measured: 'nothing_changed' } })
      expect((await preview(fire([W2]))).row).toMatchObject({ status: 'applied', decision_source: 'mode' })
    })

    it('asks when the preview was replaced or dismissed before it ran', async () => {
      const change = await waiting(fire([W1]))
      await asAnna(() => changing.dismissChange(ANNA, projectId, change.changeId))
      expect(await run(change)).toMatchObject({ decisionSource: null })
      expect(reasons(await lastRow())).toEqual(['outdated'])
      expect(program.writes).toEqual([])
    })

    it('is written once in two windows, whether both run it or one presses the button', async () => {
      const both = await waiting(fire([W1]))
      await Promise.all([run(both), run(both)])
      expect(program.writes).toHaveLength(1)
      const pressed = await waiting(fire([W2]))
      const [ran, clicked] = await Promise.allSettled([run(pressed), click(pressed.id)])
      expect(program.writes).toHaveLength(2)
      expect([ran.status, clicked.status]).toContain('fulfilled')
      expect(await lastRow()).toMatchObject({ status: 'applied' })
    })
  })

  describe('a result that is not what was announced', () => {
    const writesWithoutConfirming = (kind: CadCallKind) => {
      if (kind !== 'apply' || program.writes.length > 0) return null
      program.answerNextWriteWith = {
        outcome: 'completed',
        result: { changes: [{ guid: W1, type: 'Wall', elementId: 'W-1', story: 0, action: 'set', field: FIRE, before: 'EI 60', after: 'EI 90' }], verified: 0, unverified: 1, undoName: 'Feuerwiderstand', alsoChanged: [], takeBack: 'whole', stays: [], trail: { name: 'Feuerwiderstand', steps: ['Feuerwiderstand'], before: {}, after: {} } },
      } as never
      return null
    }

    it('is taken back at once and said so, and one is enough: the switch is back on asking until the person sets it again', async () => {
      program.alsoChanged = [NEIGHBOUR]
      const { said, row } = await preview(heights([W1], 3))
      expect(program.elements.get(W1)?.details.height).toBe(2.8)
      expect(said).toContain('TAKEN BACK')
      expect(said).toContain('the switch is back on asking first')
      expect(row).toMatchObject({ status: 'failed', decision_source: 'mode', decision_facts: { measured: 'otherwise', takenBack: 'by_mode', differs: [{ code: 'touched_more', count: 1 }] } })
      expect(await decided()).toMatchObject([{ id: row.id, status: 'failed', takenBack: true }])
      expect(await modeNow()).toBe('ask')
      expect(audited.mock.calls.map(([event]) => event).filter(({ action }) => action === 'agent.work_mode.chosen').at(-1)?.metadata).toMatchObject({ mode: 'ask', previous: 'report', missed: row.id })
      program.alsoChanged = []
      expect((await preview(fire([W2]))).row).toMatchObject({ status: 'proposed', decision_source: null })
      await switchTo('report')
      expect((await preview(fire([W3]))).row).toMatchObject({ status: 'applied', decision_source: 'mode' })
    })

    it('stops what was weighed as safe before the miss and had not begun', async () => {
      const change = await waiting(fire([W2]))
      const weighed = await change.weigh()
      program.alsoChanged = [NEIGHBOUR]
      await preview(heights([W1], 3))
      const writes = program.writes.length
      expect(await asAnna(() => standing.runOnStandingYes(ANNA, change.id, autonomy.changeStandsAlone, weighed))).toMatchObject({ status: 'proposed', decisionSource: null })
      expect(program.writes).toHaveLength(writes)
    })

    it('counts a value that did not read back as asked', async () => {
      holdBack = writesWithoutConfirming
      const { row } = await preview(fire([W1]))
      expect(row.decision_facts).toMatchObject({ measured: 'otherwise', takenBack: 'by_mode', differs: [{ code: 'not_confirmed', count: 1 }] })
    })

    it('is not what Archicad adjusted on the same element: that stands, and the next one runs too', async () => {
      program.alsoChanged = [{ ...NEIGHBOUR, guid: W1, type: 'Wall', field: 'referenceLineLocation' }]
      const { said, row } = await preview(heights([W1], 3))
      expect(row).toMatchObject({ status: 'applied', decision_facts: { measured: 'as_announced', differs: [] } })
      expect(row.decision_facts?.takenBack).toBeUndefined()
      expect(program.elements.get(W1)?.details.height).toBe(3)
      expect(said).toContain('what was asked for is confirmed')
      expect(said).toContain('claim nothing about the rest')
      program.alsoChanged = []
      expect((await preview(fire([W2]))).row).toMatchObject({ status: 'applied', decision_source: 'mode' })
    })

    it('leaves alone what somebody worked on in between, says it stands, and asks from then on', async () => {
      program.alsoChanged = [NEIGHBOUR]
      holdBack = (kind) => (kind === 'undo' && program.undoSteps.length === 1 ? (program.somebodyElseDoes('Wand verschieben'), null) : null)
      program.editedSince = [W1]
      const { said, row } = await preview(heights([W1], 3))
      expect(row).toMatchObject({ status: 'applied', decision_facts: { measured: 'otherwise' } })
      expect(row.decision_facts?.takenBack).toBeUndefined()
      expect(program.elements.get(W1)?.details.height).toBe(3)
      expect(said).toContain('NOT as announced, and it could not be taken back')
      expect(await modeNow()).toBe('ask')
    })

    it('is a miss too when the way back that was promised is not there afterwards', async () => {
      program.undoesByName = false
      const { said, row } = await preview(heights([W1], 3))
      expect(row).toMatchObject({ status: 'applied', decision_facts: { measured: 'otherwise', differs: [{ code: 'no_way_back' }] } })
      expect(row.decision_facts?.takenBack).toBeUndefined()
      expect(said).toContain('NOT as announced, and it could not be taken back')
      expect(await modeNow()).toBe('ask')
    })

    it('is said loudly where it cannot be taken back', async () => {
      program.alsoChanged = [NEIGHBOUR]
      program.staysOtherwise = [W1]
      const { said, row } = await preview(heights([W1], 3))
      expect(said).toContain('NOT as announced, and it could not be taken back')
      expect(row).toMatchObject({ status: 'applied', decision_facts: { measured: 'otherwise' } })
      expect((await card(row.id)).decision).toMatchObject({ takenBack: null })
      expect(await modeNow()).toBe('ask')
    })
  })

  describe('the rooms beside it, which Archicad works out later', () => {
    const room = { guid: randomUUID(), elementId: 'R-01', story: 0, name: 'Bad', number: '02' }
    const roomsEnd = (updated: boolean) => {
      program.zonesBeside = [room]
      program.answerZonesWith = { outcome: 'completed', result: { updatedZones: updated ? [room] : [], outdatedZones: updated ? [] : [room] } }
    }

    it('are waited for before anything is called done', { timeout: 10_000 }, async () => {
      roomsEnd(true)
      let release = () => {}
      const held = new Promise<void>((resolve) => (release = resolve))
      holdBack = (kind) => (kind === 'zones' ? held : null)
      const first = preview(fire([W1]))
      await vi.waitFor(async () => expect((await rows()).at(-1)).toMatchObject({ applying_by: ANNA.userId }), 5_000)
      await vi.waitFor(() => expect(program.asked.map(({ kind }) => kind)).toContain('apply'), 5_000)
      await new Promise((resolve) => setTimeout(resolve, 700))
      expect((await card((await lastRow()).id)).decision).toMatchObject({ running: true, measured: null })
      release()
      expect((await first).row).toMatchObject({ status: 'applied', decision_facts: { measured: 'as_announced', differs: [] } })
      expect(await modeNow()).toBe('report')
    })

    it('are no reason to take it back when they keep their old area, and the next one runs too', async () => {
      roomsEnd(false)
      const { row } = await preview(fire([W1]))
      expect(row).toMatchObject({ status: 'applied', decision_facts: { measured: 'as_announced', differs: [] } })
      expect(fireOf(W1)).toBe('EI 90')
      expect(await modeNow()).toBe('report')
      program.zonesBeside = []
      expect((await preview(fire([W2]))).row).toMatchObject({ status: 'applied', decision_source: 'mode' })
    })
  })

  it('lets no agent switch it on: that waits for the person', async () => {
    await switchTo('ask')
    const answer = await asAnna(() => door.callOperationTool({ principal: principal() }, { name: 'preference-change', input: { act: 'work-mode', mode: 'report' } }))
    expect(wordsOf(answer)).toContain('Waits for the person')
    expect(await asAnna(() => modes.workModeView(ANNA))).toMatchObject({ mode: 'ask' })
    for (const source of ['agent', 'mode'] as const) {
      await expect(asAnna(() => acting.runAsActingSession(ANNA, () => modes.chooseWorkMode(ANNA, 'report', request()), 'agent', { decisionSource: source } as never))).rejects.toMatchObject({ status: 403 })
    }
  })
})
