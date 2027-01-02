/**
 * @vitest-environment node
 *
 * The connection to a person's CAD program against a REAL Postgres (the cad migrations), through the
 * restricted runtime role:
 *
 *   scripts/rls-test-db.sh --only bff/cad/cad.integration.spec.ts
 *
 * The machine is played by calling the connector's own service, as its routes do.
 */

import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { runAsActingSession } from '@/lib/agent-api/acting-session'
import { resolvePerson } from '@/lib/auth/person'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { CadCallKind, CadResult, CadSyncRequest } from './wire'

vi.mock('@/lib/authz/projects', () => ({ requireProjectAccess: vi.fn(async () => ({ role: 'project-editor' })) }))
const DOCUMENT_ID = vi.hoisted(() => '00000000-0000-4000-8000-0000000000d1')
const projectsHolding = vi.fn(async (_session: unknown, projects: readonly { id: string }[]) => projects)
vi.mock('@/lib/projects/service', async (importOriginal) => ({ ...(await importOriginal<object>()), projectsHolding }))
vi.mock('@/lib/auth/pinned-session', () => ({ membershipNow: vi.fn(async () => 'member') }))
vi.mock('@/lib/auth/person', () => ({ resolvePerson: vi.fn(async () => ({ name: 'Anna Berger', email: null, organizationName: 'Berger Architekten' })) }))
const forgetBlobs = vi.fn(async (_organizationId: string, _fileIds: readonly string[]): Promise<string[]> => [])
vi.mock('@/lib/files/blobs', () => ({ forgetBlobs, readBlob: vi.fn(async () => null) }))
vi.mock('@/lib/documents/shelf-upload', () => ({ uploadDocument: vi.fn(async () => ({ documentId: DOCUMENT_ID, status: 'uploaded', filename: 'Haus.ifc' })) }))

vi.mock('./live', async (importOriginal) => ({ ...(await importOriginal<typeof import('./live')>()), tellPerson: vi.fn(async () => undefined) }))

const url = process.env.TEST_DATABASE_URL
const ORG = `org_cad_${Date.now()}`
const KEY = 'a'.repeat(64)
const BASIS = 'b'.repeat(64)
const DOOR = '11111111-1111-4111-8111-111111111111'

const sessionOf = (userId: string, organizationId = ORG) =>
  ({ userId, organizationId, featureFlags: ['cad-connector'], permissions: [] }) as Partial<AuthorizedSession> as AuthorizedSession
const ANNA = sessionOf('user_cad_anna')
const BEN = sessionOf('user_cad_ben')

describe.skipIf(!url)('a CAD program connected to the workspace, against Postgres', () => {
  let connection: typeof import('./connection-service')
  let connector: typeof import('./connector-service')
  let model: typeof import('./model-service')
  let changing: typeof import('./change-service')
  let showing: typeof import('./show-service')
  let exports: typeof import('./export-service')
  let sweep: typeof import('./sweep')
  let calls: typeof import('./call-repository')
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let projectId = ''

  const execute = async <T>(session: AuthorizedSession, query: ReturnType<typeof sql>): Promise<T[]> =>
    (await withTenant({ organizationId: session.organizationId, userId: session.userId }, () => db.execute(query))) as unknown as T[]

  const report = (instanceId: string, over: Partial<CadSyncRequest> = {}): CadSyncRequest => ({
    protocol: 1,
    connectorVersion: '0.1.0',
    busy: false,
    workingOn: [],
    waitSeconds: 0,
    problems: [],
    accepts: ['show.bringsIntoView'],
    telemetry: 'on',
    instances: [
      {
        instanceId,
        projectName: 'Haus',
        projectKey: KEY,
        projectKind: 'solo',
        archicadVersion: '29',
        tapirVersion: '3.0.0',
        warning: null,
        modelRevision: '1',
        selection: { count: 1, guids: [DOOR] },
        waiting: null,
        highlighted: false,
        stateHash: null,
      },
    ],
    ...over,
  })

  async function machineOf(session: AuthorizedSession) {
    const { code } = await connection.createCode(session)
    const { token } = await connector.enroll({ code, deviceName: 'PC-07', platform: 'windows', deviceModel: null, connectorVersion: '0.1.0', telemetry: 'on' })
    const request = new Request('https://office.test', { headers: { authorization: `Bearer ${token}` } })
    const instanceId = randomUUID()
    const sync = async (over: Partial<CadSyncRequest> = {}) =>
      connector.sync(await connector.requireDevice(request), report(instanceId, over), new AbortController().signal)
    const answer = async (callId: string, result: CadResult) => connector.acceptResult(await connector.requireDevice(request), callId, result)
    const work = async (respond: (kind: CadCallKind, input: Record<string, unknown>) => CadResult) => {
      const { call } = await sync({ waitSeconds: 10 })
      if (!call) throw new Error('no call came')
      await answer(call.id, respond(call.kind as CadCallKind, call.input as Record<string, unknown>))
      return call
    }
    await sync()
    return { code, token, request, instanceId, sync, answer, work }
  }

  const completed = (result: Record<string, unknown>): CadResult => ({ outcome: 'completed', result })
  const change = { title: 'Türen EG auf EI2 30-C', properties: [{ guid: DOOR, property: 'Brandschutz/Feuerwiderstand', value: 'EI2 30-C' }], steps: [], cautions: [], leftOut: [], replaces: [], numbering: [], sets: [] }
  const row = { guid: DOOR, type: 'Door', elementId: 'T-01', story: 0, action: 'set', field: 'Brandschutz/Feuerwiderstand', before: null, after: 'EI2 30-C' }

  async function previewed(machine: Awaited<ReturnType<typeof machineOf>>) {
    const [preview] = await Promise.all([
      changing.previewChange(ANNA, projectId, change),
      machine.work(() => completed({ basis: BASIS, changes: [row], unchanged: 0 })),
    ])
    return preview
  }

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    vi.stubEnv('REDIS_URL', '')
    withTenant = (await import('@/lib/db/tenant-context')).withTenant
    db = (await import('@/lib/db')).getDb()
    connection = await import('./connection-service')
    connector = await import('./connector-service')
    model = await import('./model-service')
    changing = await import('./change-service')
    showing = await import('./show-service')
    exports = await import('./export-service')
    sweep = await import('./sweep')
    calls = await import('./call-repository')
    const [project] = await execute<{ id: string }>(
      ANNA,
      sql`INSERT INTO projects (organization_id, name, created_by, collection_name) VALUES (${ORG}, 'Lindengasse', ${ANNA.userId}, ${`c_${randomUUID()}`}) RETURNING id`
    )
    projectId = project.id
  })
  beforeEach(async () => {
    for (const session of [ANNA, BEN]) await execute(session, sql`DELETE FROM cad_devices`)
    await execute(ANNA, sql`DELETE FROM cad_changes`)
    await execute(ANNA, sql`DELETE FROM cad_showings`)
    await execute(ANNA, sql`DELETE FROM cad_calls`)
    forgetBlobs.mockReset().mockResolvedValue([])
  })
  afterAll(() => vi.unstubAllEnvs())

  it('trades a code for a token once, for one of two machines, while it is fresh, and never takes it as a token', async () => {
    const enroll = (code: string, deviceName = 'X') => connector.enroll({ code, deviceName, platform: 'windows', deviceModel: null, connectorVersion: '1', telemetry: 'on' })
    const { code } = await connection.createCode(ANNA)
    const tries = await Promise.allSettled([enroll(code, 'A'), enroll(code, 'B')])
    expect(tries.map((one) => one.status).sort()).toEqual(['fulfilled', 'rejected'])
    await expect(enroll(code)).rejects.toMatchObject({ status: 401 })
    const old = await connection.createCode(ANNA, new Date(Date.now() - 11 * 60_000))
    await expect(enroll(old.code)).rejects.toMatchObject({ status: 401 })
    const fresh = await connection.createCode(ANNA)
    await expect(connector.requireDevice(new Request('https://office.test', { headers: { authorization: `Bearer ${fresh.code}` } }))).rejects.toMatchObject({ status: 401 })
  })

  it('names whoever has no name by their address, and keeps the code while nobody can be named', async () => {
    const enroll = (code: string) => connector.enroll({ code, deviceName: 'X', platform: 'windows', deviceModel: null, connectorVersion: '1', telemetry: 'on' })
    const { code } = await connection.createCode(ANNA)
    vi.mocked(resolvePerson).mockRejectedValueOnce(new Error('the directory is away'))
    await expect(enroll(code)).rejects.toMatchObject({ status: 503 })
    vi.mocked(resolvePerson).mockResolvedValueOnce({ name: null, email: 'anna@office.test', organizationName: 'Berger Architekten' })
    expect(await enroll(code)).toMatchObject({ personName: 'anna@office.test', organizationName: 'Berger Architekten' })
  })

  it('shows a machine and its model to its own person only', async () => {
    await machineOf(ANNA)
    expect(await connection.getConnection(ANNA)).toMatchObject({ devices: [{ name: 'PC-07', live: true }], models: [{ projectName: 'Haus' }] })
    expect(await connection.getConnection(BEN)).toEqual({ installers: [], devices: [], models: [], sharesModels: true, officeReports: 'on' })
    expect(await execute(BEN, sql`SELECT id FROM cad_instances`)).toHaveLength(0)
  })

  it('offers a model for linking again once its project is closed to the person', async () => {
    await machineOf(ANNA)
    await connection.linkModel(ANNA, projectId, KEY, { shares: true })
    expect((await connection.getConnection(ANNA)).models[0].linkedProjectId).toBe(projectId)
    projectsHolding.mockResolvedValueOnce([])
    expect((await connection.getConnection(ANNA)).models[0]).toMatchObject({ linkedProjectId: null, linkedProjectName: null })
    await connection.unlinkModel(ANNA, projectId, KEY)
  })

  it('cuts a machine off at once', async () => {
    const { request } = await machineOf(ANNA)
    const { devices } = await connection.getConnection(ANNA)
    await expect(connection.disconnectDevice(BEN, devices[0].id)).rejects.toMatchObject({ status: 404 })
    await connection.disconnectDevice(ANNA, devices[0].id)
    await expect(connector.requireDevice(request)).rejects.toMatchObject({ status: 401 })
  })

  it('reads the linked model through the machine, and leaves no copy behind', async () => {
    const machine = await machineOf(ANNA)
    await expect(model.readModel(ANNA, projectId, { view: 'overview' })).rejects.toMatchObject({ status: 409, details: { reason: 'other_model' } })
    await connection.linkModel(ANNA, projectId, KEY, { shares: true })
    const [answer, call] = await Promise.all([
      model.readModel(ANNA, projectId, { view: 'overview' }),
      machine.work(() => completed({ projectName: 'Haus', stories: [], elementCounts: { Door: 1 } })),
    ])
    expect(answer).toMatchObject({ elementCounts: { Door: 1 } })
    expect(call).toMatchObject({ kind: 'overview', input: {} })
    expect(await execute(ANNA, sql`SELECT id FROM cad_calls`)).toHaveLength(0)
  })

  it('gives a call to the machine it was asked of, never to another person’s', async () => {
    const anna = await machineOf(ANNA)
    const ben = await machineOf(BEN)
    await connection.linkModel(ANNA, projectId, KEY, { shares: true })
    const reading = model.readModel(ANNA, projectId, { view: 'overview' })
    const { call } = await anna.sync({ waitSeconds: 10 })
    expect((await ben.sync()).call).toBeNull()
    await expect(ben.answer(call?.id ?? '', completed({ forged: true }))).rejects.toMatchObject({ status: 404 })
    await anna.answer(call?.id ?? '', completed({ genuine: true }))
    expect(await reading).toEqual({ genuine: true })
  })

  it('files an exported model as the person, and tells nobody else of it', async () => {
    const machine = await machineOf(ANNA)
    await connection.linkModel(ANNA, projectId, KEY, { shares: true })
    const filing = exports.exportModel(ANNA, projectId, 'file', {}, new Request('https://office.test'))
    const { call } = await machine.sync({ waitSeconds: 10 })
    expect(await calls.attachFile(await connector.requireDevice(machine.request), call?.id ?? '', { fileId: randomUUID(), fileBytes: 10 })).toBe(true)
    await machine.answer(call?.id ?? '', completed({ bytes: 10, sha256: BASIS }))
    expect(await filing).toMatchObject({ status: 'filed', document: { documentId: DOCUMENT_ID } })
    expect(await exports.getWork(ANNA, projectId, call?.id ?? '')).toMatchObject({ status: 'filed' })
    await expect(exports.getWork(BEN, projectId, call?.id ?? '')).rejects.toMatchObject({ status: 404 })
  })

  const age = (seconds: number) =>
    execute(ANNA, sql`UPDATE cad_calls SET created_at = created_at - make_interval(secs => ${seconds}), deadline_at = deadline_at - make_interval(secs => ${seconds}), finished_at = finished_at - make_interval(secs => ${seconds})`)
  const waiting = () => execute<{ id: string }>(ANNA, sql`SELECT id FROM cad_calls`)

  const queued = (kinds: readonly string[]) =>
    vi.waitFor(async () => expect((await execute<{ kind: string }>(ANNA, sql`SELECT kind FROM cad_calls ORDER BY created_at, id`)).map(({ kind }) => kind)).toEqual(kinds))
  const applied = { changes: [row], verified: 1, unverified: 0, undoName: 'x', takeBack: 'whole', stays: [] }

  it('takes a click before what agents asked earlier, and answers them afterwards', async () => {
    const machine = await machineOf(ANNA)
    await connection.linkModel(ANNA, projectId, KEY, { shares: true })
    const preview = await previewed(machine)
    const reading = Promise.all([1, 2].map(() => model.readModel(ANNA, projectId, { view: 'overview' })))
    await queued(['overview', 'overview'])
    const applying = changing.applyChange(ANNA, projectId, preview.id)
    await queued(['overview', 'overview', 'apply'])
    const order = [await machine.work(() => completed(applied)), await machine.work(() => completed({ projectName: 'Haus' })), await machine.work(() => completed({ projectName: 'Haus' }))]
    expect(order.map(({ kind }) => kind)).toEqual(['apply', 'overview', 'overview'])
    expect(await applying).toMatchObject({ status: 'applied' })
    expect(await reading).toEqual([{ projectName: 'Haus' }, { projectName: 'Haus' }])
  })

  it('takes the look at a smaller selection first too, and keeps it before the change it is for', async () => {
    const machine = await machineOf(ANNA)
    await connection.linkModel(ANNA, projectId, KEY, { shares: true })
    const other = { ...row, guid: '22222222-2222-4222-8222-222222222222', elementId: 'T-02' }
    const two = { ...change, properties: [...change.properties, { ...change.properties[0], guid: other.guid }] }
    const [preview] = await Promise.all([
      changing.previewChange(ANNA, projectId, two),
      machine.work(() => completed({ basis: BASIS, changes: [row, other], unchanged: 0 })),
    ])
    const reading = model.readModel(ANNA, projectId, { view: 'overview' })
    await queued(['overview'])
    const applying = changing.applyChange(ANNA, projectId, preview.id, { without: [other.guid] })
    await queued(['overview', 'rehearse'])
    const order = [await machine.work(() => completed({ basis: BASIS, changes: [row], unchanged: 0 }))]
    await queued(['overview', 'apply'])
    order.push(await machine.work(() => completed(applied)), await machine.work(() => completed({ projectName: 'Haus' })))
    expect(order.map(({ kind }) => kind)).toEqual(['rehearse', 'apply', 'overview'])
    expect(await applying).toMatchObject({ status: 'applied' })
    await reading
  })

  it('lets no undo go before the zones that still follow the change', async () => {
    const machine = await machineOf(ANNA)
    await connection.linkModel(ANNA, projectId, KEY, { shares: true })
    const preview = await previewed(machine)
    const zone = { guid: '33333333-3333-4333-8333-333333333333', elementId: 'Z-01', name: 'Bad', number: '1' }
    const trail = { name: 'x', steps: ['x'], below: '', before: {}, after: {} }
    const reading = model.readModel(ANNA, projectId, { view: 'overview' })
    await queued(['overview'])
    const applying = changing.applyChange(ANNA, projectId, preview.id)
    await queued(['overview', 'apply'])
    await machine.work(() => completed({ ...applied, trail, outdatedZones: [zone], zonesFollow: true }))
    await applying
    const undoing = changing.revertChange(ANNA, projectId, preview.id)
    await queued(['overview', 'zones', 'undo'])
    const order = []
    for (let at = 0; at < 3; at += 1) {
      order.push((await machine.work((kind) => completed(kind === 'zones' ? { updatedZones: [zone], outdatedZones: [] } : kind === 'undo' ? { takenBack: true, why: null, elements: [] } : { projectName: 'Haus' }))).kind)
    }
    expect(order).toEqual(['zones', 'undo', 'overview'])
    expect(await undoing).toMatchObject({ status: 'applied' })
    await reading
  })

  it('takes a click even where no further question of an agent is taken', async () => {
    const machine = await machineOf(ANNA)
    await connection.linkModel(ANNA, projectId, KEY, { shares: true })
    const preview = await previewed(machine)
    await execute(ANNA, sql`INSERT INTO cad_calls (device_id, organization_id, user_id, instance_id, kind, input, deadline_at)
      SELECT id, organization_id, user_id, ${machine.instanceId}::uuid, 'overview', '{}'::jsonb, now() + interval '1 minute' FROM cad_devices, generate_series(1, 100)`)
    await expect(model.readModel(ANNA, projectId, { view: 'overview' })).rejects.toMatchObject({ status: 409, details: { reason: 'unavailable' } })
    const applying = changing.applyChange(ANNA, projectId, preview.id)
    await queued([...Array<string>(100).fill('overview'), 'apply'])
    expect((await machine.work(() => completed(applied))).kind).toBe('apply')
    expect(await applying).toMatchObject({ status: 'applied' })
  })

  it('calls an apply unknown by itself when its machine never comes back', async () => {
    const machine = await machineOf(ANNA)
    await connection.linkModel(ANNA, projectId, KEY, { shares: true })
    const preview = await previewed(machine)
    const applying = changing.applyChange(ANNA, projectId, preview.id)
    expect((await machine.sync({ waitSeconds: 10 })).call?.kind).toBe('apply')
    await sweep.sweepCadCalls()
    expect(await changing.getChange(ANNA, projectId, preview.id)).toMatchObject({ status: 'applying' })
    await age(600)
    await sweep.sweepCadCalls()
    expect(await applying).toMatchObject({ status: 'unknown' })
    expect(await waiting()).toHaveLength(0)
  })

  it('takes no late answer to a question whose asker is gone', async () => {
    const machine = await machineOf(ANNA)
    await connection.linkModel(ANNA, projectId, KEY, { shares: true })
    const leaving = new AbortController()
    const reading = expect(model.readModel(ANNA, projectId, { view: 'overview' }, leaving.signal)).rejects.toBeTruthy()
    const { call } = await machine.sync({ waitSeconds: 10 })
    leaving.abort()
    await reading
    await expect(machine.answer(call?.id ?? '', completed({ secret: true }))).rejects.toMatchObject({ status: 404 })
    expect(await waiting()).toHaveLength(0)
  })

  it('forgets the exported model whatever came of it', async () => {
    const machine = await machineOf(ANNA)
    await connection.linkModel(ANNA, projectId, KEY, { shares: true })
    const checking = expect(exports.exportModel(ANNA, projectId, 'check', {}, new Request('https://office.test'))).rejects.toMatchObject({ status: 503 })
    const { call } = await machine.sync({ waitSeconds: 10 })
    const fileId = randomUUID()
    await calls.attachFile(await connector.requireDevice(machine.request), call?.id ?? '', { fileId, fileBytes: 10 })
    await machine.answer(call?.id ?? '', completed({}))
    await checking
    expect(forgetBlobs).toHaveBeenCalledWith(ORG, [fileId])
  })

  it('shows what an answer showed to its own person only', async () => {
    const machine = await machineOf(ANNA)
    await connection.linkModel(ANNA, projectId, KEY, { shares: true })
    const answerId = randomUUID()
    const asked = { mode: 'highlight' as const, groups: [{ color: '#d92d20', guids: [DOOR], ifcGlobalIds: [] }] }
    await Promise.all([
      runAsActingSession(ANNA, () => showing.showInModel(ANNA, projectId, asked), 'agent', { turn: { conversationId: 'c', answerMessageId: answerId, focus: null, kind: null } }),
      machine.work(() => completed({ shown: 57, found: 57, notFound: [] })),
    ])
    expect(await showing.getShown(ANNA, projectId, answerId)).toMatchObject({ elements: 57, showing: true })
    expect(await showing.getShown(BEN, projectId, answerId)).toEqual({ elements: 0, showing: false, paintedNothing: false, plan: null })
    expect(await execute(BEN, sql`SELECT answer_id FROM cad_showings`)).toHaveLength(0)
  })
})
