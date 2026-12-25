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
import type { AuthorizedSession } from '@/lib/auth/types'
import { WINDOW_WITHOUT_ZOOM } from './shown-view'
import { cadReadInputSchema, type CadCallKind, type CadModelRead, type CadReadInput, type CadResult, type CadSyncRequest } from './wire'

vi.mock('@/lib/authz/projects', () => ({ requireProjectAccess: vi.fn(async () => ({ role: 'project-editor' })) }))
const DOCUMENT_ID = vi.hoisted(() => '00000000-0000-4000-8000-0000000000d1')
const projectsHolding = vi.fn(async (_session: unknown, projects: readonly { id: string }[]) => projects)
vi.mock('@/lib/projects/service', async (importOriginal) => ({ ...(await importOriginal<object>()), projectsHolding }))
vi.mock('@/lib/auth/pinned-session', () => ({ membershipNow: vi.fn(async () => 'member') }))
vi.mock('@/lib/auth/person', () => ({ resolvePerson: vi.fn(async () => ({ name: 'Anna Berger', email: null, organizationName: 'Berger Architekten' })) }))
const forgetBlobs = vi.fn(async (_organizationId: string, _fileIds: readonly string[]): Promise<string[]> => [])
vi.mock('@/lib/files/blobs', () => ({ forgetBlobs, readBlob: vi.fn(async () => null) }))
vi.mock('@/lib/documents/shelf-upload', () => ({ uploadDocument: vi.fn(async () => ({ documentId: DOCUMENT_ID, status: 'uploaded', filename: 'Haus.ifc' })) }))

const tellPerson = vi.fn(async (_owner: unknown, _event: unknown) => undefined)
vi.mock('./live', async (importOriginal) => ({ ...(await importOriginal<typeof import('./live')>()), tellPerson }))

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

  it('trades a code for a token once, and the code is dead after', async () => {
    const { code, request } = await machineOf(ANNA)
    await expect(connector.enroll({ code, deviceName: 'X', platform: 'windows', deviceModel: null, connectorVersion: '1', telemetry: 'on' })).rejects.toMatchObject({ status: 401 })
    expect((await connector.requireDevice(request)).name).toBe('PC-07')
  })

  it('lets only one of two machines use the same code', async () => {
    const { code } = await connection.createCode(ANNA)
    const tries = await Promise.allSettled(
      ['A', 'B'].map((deviceName) => connector.enroll({ code, deviceName, platform: 'windows', deviceModel: null, connectorVersion: '1', telemetry: 'on' }))
    )
    expect(tries.map((one) => one.status).sort()).toEqual(['fulfilled', 'rejected'])
  })

  it('refuses a code that is too old, and a code sent as a token', async () => {
    const old = await connection.createCode(ANNA, new Date(Date.now() - 11 * 60_000))
    await expect(connector.enroll({ code: old.code, deviceName: 'X', platform: 'windows', deviceModel: null, connectorVersion: '1', telemetry: 'on' })).rejects.toMatchObject({ status: 401 })
    const { code } = await connection.createCode(ANNA)
    const request = new Request('https://office.test', { headers: { authorization: `Bearer ${code}` } })
    await expect(connector.requireDevice(request)).rejects.toMatchObject({ status: 401 })
  })

  it('shows a machine and its model to its own person only', async () => {
    await machineOf(ANNA)
    expect(await connection.getConnection(ANNA)).toMatchObject({ devices: [{ name: 'PC-07', live: true }], models: [{ projectName: 'Haus' }] })
    expect(await connection.getConnection(BEN)).toEqual({ installers: [], devices: [], models: [], sharesModels: true, officeReports: 'on' })
    expect(await execute(BEN, sql`SELECT id FROM cad_instances`)).toHaveLength(0)
  })

  it('counts a machine that comes back with another connector as a new connection, though it was never away', async () => {
    const machine = await machineOf(ANNA)
    const { recordSync } = await import('./device-repository')
    const before = await connector.requireDevice(machine.request)
    expect((await recordSync(before, report(machine.instanceId), new Date())).connection).toBe(false)
    const updated = report(machine.instanceId, { connectorVersion: '0.1.0.147' })
    expect((await recordSync(await connector.requireDevice(machine.request), updated, new Date())).connection).toBe(true)
  })

  it('keeps why a machine cannot reach its model, and forgets it once it can', async () => {
    const machine = await machineOf(ANNA)
    const problems = [{ reason: 'missing_tapir' as const, message: 'Tapir is not installed.', instanceId: null }]
    await machine.sync({ problems, instances: [] })
    expect((await connection.getConnection(ANNA)).devices[0].problems).toMatchObject([{ reason: 'missing_tapir' }])
    await machine.sync()
    expect((await connection.getConnection(ANNA)).devices[0].problems).toEqual([])
  })

  it('says whether colours still lie over the drawing', async () => {
    const machine = await machineOf(ANNA)
    const [own] = report(randomUUID(), {}).instances
    const instances = (highlighted: boolean) => [{ ...own, highlighted }]
    const standing = async () => (await connection.getConnection(ANNA)).models.some(({ instanceId, highlighted }) => instanceId === own.instanceId && highlighted)
    await machine.sync({ instances: instances(true) })
    expect(await standing()).toBe(true)
    await machine.sync({ instances: instances(false) })
    expect(await standing()).toBe(false)
  })

  it('leaves copying unanswered when the person has not said, and keeps their answer once they have', async () => {
    await machineOf(ANNA)
    const shares = async () => (await connection.getConnection(ANNA)).models[0].shares
    await connection.linkModel(ANNA, projectId, KEY)
    expect(await shares()).toBeNull()
    await connection.linkModel(ANNA, projectId, KEY, { shares: true })
    expect(await shares()).toBe(true)
    await connection.linkModel(ANNA, projectId, KEY)
    expect(await shares()).toBe(true)
    await connection.unlinkModel(ANNA, projectId, KEY)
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

  it('previews a change, applies it once, and keeps what the machine read back', async () => {
    const machine = await machineOf(ANNA)
    await connection.linkModel(ANNA, projectId, KEY, { shares: true })
    const preview = await previewed(machine)
    expect(preview).toMatchObject({ status: 'previewed', changes: [{ after: 'EI2 30-C' }] })

    const [first, second, call] = await Promise.all([
      changing.applyChange(ANNA, projectId, preview.id),
      changing.applyChange(ANNA, projectId, preview.id),
      machine.work(() => completed({ changes: [row], verified: 1, unverified: 0, undoName: 'Türen' })),
    ])
    expect(call).toMatchObject({ kind: 'apply', input: { basis: BASIS, title: change.title } })
    expect([first.status, second.status].sort()).toContain('applied')
    expect((await machine.sync()).call).toBeNull()
    expect(await changing.applyChange(ANNA, projectId, preview.id)).toMatchObject({ status: 'applied', outcome: { verified: 1, undoName: 'Türen' } })
  })

  it('says a drifted change was refused and wrote nothing', async () => {
    const machine = await machineOf(ANNA)
    await connection.linkModel(ANNA, projectId, KEY, { shares: true })
    const preview = await previewed(machine)
    const [settled] = await Promise.all([
      changing.applyChange(ANNA, projectId, preview.id),
      machine.work(() => ({ outcome: 'failed', error: { code: 'drift', message: '1 value changed.', changed: 'none' } })).then(() =>
        machine.work(() => completed({ basis: KEY, changes: [{ ...row, before: 'EI 30' }], unchanged: 0 }))
      ),
    ])
    expect(settled).toMatchObject({ status: 'refused', outcome: { error: { code: 'drift' }, conflicts: [{ elementId: 'T-01', now: 'EI 30' }] } })
  })

  it('calls an apply unknown when the machine lost it, and never sends it again', async () => {
    const machine = await machineOf(ANNA)
    await connection.linkModel(ANNA, projectId, KEY, { shares: true })
    const preview = await previewed(machine)
    const applying = changing.applyChange(ANNA, projectId, preview.id)
    const { call } = await machine.sync({ waitSeconds: 10 })
    expect(call?.kind).toBe('apply')
    await execute(ANNA, sql`UPDATE cad_calls SET started_at = now() - interval '1 minute'`)
    expect((await machine.sync()).call).toBeNull()
    expect(await applying).toMatchObject({ status: 'unknown', outcome: { error: { changed: 'unknown' } } })
  })

  it('hands out one call at a time when a script asks all its questions at once', async () => {
    const machine = await machineOf(ANNA)
    await connection.linkModel(ANNA, projectId, KEY, { shares: true })
    const asked = Array.from({ length: 50 }, () => model.readModel(ANNA, projectId, { view: 'overview' }))
    const waiting = async () => (await execute<{ n: number }>(ANNA, sql`SELECT count(*)::int AS n FROM cad_calls WHERE status = 'queued'`))[0].n
    await vi.waitFor(async () => expect(await waiting()).toBe(50))
    for (let left = 49; left >= 0; left -= 1) {
      const { call } = await machine.sync()
      expect(await waiting()).toBe(left)
      await machine.answer(call?.id ?? '', completed({ projectName: 'Haus', stories: [], elementCounts: {}, selection: { count: 0, rows: [] } }))
    }
    await Promise.all(asked)
  })

  it('hands a call back when the machine hung up before it could read it', async () => {
    const machine = await machineOf(ANNA)
    await connection.linkModel(ANNA, projectId, KEY, { shares: true })
    const reading = model.readModel(ANNA, projectId, { view: 'overview' })
    const { call } = await machine.sync({ waitSeconds: 10 })
    await calls.returnUndelivered(await connector.requireDevice(machine.request), call?.id ?? '')
    const again = await machine.work(() => completed({ second: true }))
    expect(again.id).toBe(call?.id)
    expect(await reading).toEqual({ second: true })
  })

  it('reads the model while an exported file is still on its way', async () => {
    const machine = await machineOf(ANNA)
    await connection.linkModel(ANNA, projectId, KEY, { shares: true })
    const checking = expect(exports.exportModel(ANNA, projectId, 'check', {}, new Request('https://office.test'))).rejects.toMatchObject({ status: 503 })
    const exported = (await machine.sync({ waitSeconds: 10 })).call
    await execute(ANNA, sql`UPDATE cad_calls SET started_at = now() - interval '5 minutes'`)
    const polling = machine.sync({ workingOn: [exported?.id ?? ''], waitSeconds: 10 })
    const reading = model.readModel(ANNA, projectId, { view: 'overview' })
    const { call } = await polling
    expect(call?.kind).toBe('overview')
    await machine.answer(call?.id ?? '', completed({ read: true }))
    expect(await reading).toEqual({ read: true })
    await machine.sync({ workingOn: [] })
    await checking
  })

  it('gives an open long poll the call for a project that was opened after the poll began', async () => {
    const machine = await machineOf(ANNA)
    await connection.linkModel(ANNA, projectId, KEY, { shares: true })
    await machine.sync({ busy: true, instances: [] })
    const polling = machine.sync({ waitSeconds: 10, instances: [] })
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect((await machine.sync({ busy: true })).call).toBeNull()
    const reading = model.readModel(ANNA, projectId, { view: 'overview' })
    const { call } = await polling
    expect(call?.kind).toBe('overview')
    await machine.answer(call?.id ?? '', completed({ opened: true }))
    expect(await reading).toEqual({ opened: true })
  })

  it('leaves a change open for another try when its machine is cut off before it took it', async () => {
    const machine = await machineOf(ANNA)
    await connection.linkModel(ANNA, projectId, KEY, { shares: true })
    const preview = await previewed(machine)
    const applying = expect(changing.applyChange(ANNA, projectId, preview.id)).rejects.toMatchObject({ status: 503, details: { changed: 'none' } })
    await vi.waitFor(async () => expect(await execute(ANNA, sql`SELECT id FROM cad_calls`)).toHaveLength(1))
    const { devices } = await connection.getConnection(ANNA)
    await connection.disconnectDevice(ANNA, devices[0].id)
    expect(await changing.getChange(ANNA, projectId, preview.id)).toMatchObject({ status: 'previewed' })
    await applying
  })

  it('files an exported model as the person, and says so when asked later', async () => {
    const machine = await machineOf(ANNA)
    await connection.linkModel(ANNA, projectId, KEY, { shares: true })
    const request = new Request('https://office.test')
    const filing = exports.exportModel(ANNA, projectId, 'file', {}, request)
    const { call } = await machine.sync({ waitSeconds: 10 })
    expect(call).toMatchObject({ kind: 'publish', input: { fileName: 'Haus.ifc' } })
    expect(await calls.attachFile(await connector.requireDevice(machine.request), call?.id ?? '', { fileId: randomUUID(), fileBytes: 10 })).toBe(true)
    await machine.answer(call?.id ?? '', completed({ bytes: 10, sha256: BASIS, coverage: [{ type: 'Wall', inModel: 255, inFile: 5 }] }))
    const document = { documentId: DOCUMENT_ID, filename: 'Haus.ifc', complete: false, coverage: [{ type: 'Wall', inModel: 255, inFile: 5 }] }
    expect(await filing).toEqual({ status: 'filed', document })
    expect(await exports.getWork(ANNA, projectId, call?.id ?? '')).toMatchObject({ status: 'filed' })
    await expect(exports.getWork(BEN, projectId, call?.id ?? '')).rejects.toMatchObject({ status: 404 })
  })

  it('does not call an export done when no file came with it', async () => {
    const machine = await machineOf(ANNA)
    await connection.linkModel(ANNA, projectId, KEY, { shares: true })
    const filing = exports.exportModel(ANNA, projectId, 'file', {}, new Request('https://office.test'))
    const failing = expect(filing).rejects.toMatchObject({ status: 503 })
    await machine.work(() => completed({ bytes: 10, sha256: BASIS }))
    await failing
  })

  const age = (seconds: number) =>
    execute(ANNA, sql`UPDATE cad_calls SET created_at = created_at - make_interval(secs => ${seconds}), deadline_at = deadline_at - make_interval(secs => ${seconds}), finished_at = finished_at - make_interval(secs => ${seconds})`)
  const waiting = () => execute<{ id: string; device_id: string | null }>(ANNA, sql`SELECT id, device_id FROM cad_calls`)

  it('says while a change is written what the program waits for, and tells the person’s other windows', async () => {
    const machine = await machineOf(ANNA)
    await connection.linkModel(ANNA, projectId, KEY, { shares: true })
    const preview = await previewed(machine)
    const applying = changing.applyChange(ANNA, projectId, preview.id)
    const { call } = await machine.sync({ waitSeconds: 10 })
    const [instance] = report(call!.instanceId).instances
    const waiting = async () => (await changing.getChange(ANNA, projectId, preview.id)).waiting
    const tell = (state: 'question' | 'drawing' | null) =>
      machine.sync({ busy: true, workingOn: [call!.id], instances: [{ ...instance, waiting: state }] })
    expect(await waiting()).toBeNull()
    for (const state of ['drawing', 'question', null] as const) {
      tellPerson.mockClear()
      await tell(state)
      expect(await waiting()).toBe(state)
      expect(tellPerson).toHaveBeenCalledWith(expect.objectContaining({ userId: ANNA.userId }), { kind: 'cad.connection' })
    }
    await tell('drawing')
    await machine.answer(call!.id, { outcome: 'failed', error: { code: 'drawing', message: 'The person is drawing.', changed: 'none' } })
    await expect(applying).rejects.toMatchObject({ details: { reason: 'drawing', changed: 'none' } })
    expect(await changing.getChange(ANNA, projectId, preview.id)).toMatchObject({ status: 'previewed', waiting: null })
  })

  it('says that nothing is heard of the program any more while a change is written', async () => {
    const machine = await machineOf(ANNA)
    await connection.linkModel(ANNA, projectId, KEY, { shares: true })
    const preview = await previewed(machine)
    const applying = changing.applyChange(ANNA, projectId, preview.id)
    const { call } = await machine.sync({ waitSeconds: 10 })
    await execute(ANNA, sql`UPDATE cad_instances SET last_seen_at = last_seen_at - interval '5 minutes'`)
    expect(await changing.getChange(ANNA, projectId, preview.id)).toMatchObject({ status: 'applying', waiting: 'away' })
    await machine.sync({ busy: true, workingOn: [call!.id] })
    expect(await changing.getChange(ANNA, projectId, preview.id)).toMatchObject({ status: 'applying', waiting: null })
    await machine.answer(call!.id, { outcome: 'failed', error: { code: 'archicad', message: 'It did not run.', changed: 'none' } })
    await Promise.allSettled([applying])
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

  it('leaves no change applying when a machine is cut off while its change is accepted', async () => {
    for (let round = 0; round < 8; round += 1) {
      const machine = await machineOf(ANNA)
      await connection.linkModel(ANNA, projectId, KEY, { shares: true })
      const preview = await previewed(machine)
      const { devices } = await connection.getConnection(ANNA)
      await Promise.allSettled([changing.applyChange(ANNA, projectId, preview.id), connection.disconnectDevice(ANNA, devices[0].id)])
      expect((await changing.getChange(ANNA, projectId, preview.id)).status).toBe('previewed')
    }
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

  it('keeps the row of an exported model until its file is deleted, even without its machine', async () => {
    const machine = await machineOf(ANNA)
    await connection.linkModel(ANNA, projectId, KEY, { shares: true })
    const filing = expect(exports.exportModel(ANNA, projectId, 'file', {}, new Request('https://office.test'))).rejects.toBeTruthy()
    const { call } = await machine.sync({ waitSeconds: 10 })
    const fileId = randomUUID()
    await calls.attachFile(await connector.requireDevice(machine.request), call?.id ?? '', { fileId, fileBytes: 10 })
    forgetBlobs.mockResolvedValueOnce([fileId])
    const { devices } = await connection.getConnection(ANNA)
    await connection.disconnectDevice(ANNA, devices[0].id)
    expect(await waiting()).toEqual([{ id: call?.id, device_id: null }])
    await sweep.sweepCadCalls()
    expect(forgetBlobs).toHaveBeenLastCalledWith(ORG, [fileId])
    expect(await waiting()).toHaveLength(0)
    await filing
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

  it('keeps what an answer showed: its person can end it, show it again, and nobody else sees it', async () => {
    const machine = await machineOf(ANNA)
    await connection.linkModel(ANNA, projectId, KEY, { shares: true })
    const answerId = randomUUID()
    const groups = [{ color: '#d92d20', guids: [DOOR], ifcGlobalIds: [] }]
    const shown = () => showing.getShown(ANNA, projectId, answerId)
    const asked = { mode: 'highlight' as const, groups }
    const plan = { story: 0, storyName: 'EG', shapes: [{ guid: DOOR, type: 'Door', points: [[0, 0], [1, 0]], closed: false, role: 'changed' }] }
    const [told, byAgent] = await Promise.all([
      runAsActingSession(ANNA, () => showing.showInModel(ANNA, projectId, asked), 'agent', { turn: { conversationId: 'c', answerMessageId: answerId, focus: null, kind: null } }),
      machine.work(() => completed({ shown: 57, found: 57, notFound: [], plan })),
    ])
    expect(byAgent.input).toEqual({ ...asked, zoom: false, bringsIntoView: false })
    expect(told).toEqual({ shown: 57, found: 57, notFound: [], endedBy: 'Hervorhebung beenden' })
    expect(await shown()).toEqual({ elements: 57, showing: true, paintedNothing: false, plan })
    expect(await runAsActingSession(ANNA, shown, 'agent')).toMatchObject({ plan: null })
    expect(await showing.getShown(BEN, projectId, answerId)).toEqual({ elements: 0, showing: false, paintedNothing: false, plan: null })
    expect(await execute(BEN, sql`SELECT answer_id FROM cad_showings`)).toHaveLength(0)

    const clear = { mode: 'clear' as const, groups: [], zoom: false }
    await Promise.all([showing.showInModel(ANNA, projectId, clear), machine.work(() => completed({ shown: 0 }))])
    expect(await shown()).toEqual({ elements: 57, showing: false, paintedNothing: false, plan })

    const [, call] = await Promise.all([
      showing.showInModel(ANNA, projectId, { ...clear, mode: 'highlight', again: answerId }),
      machine.work(() => completed({ shown: 12, found: 56, onOtherStories: { 1: 44 }, notFound: [DOOR] })),
    ])
    expect(call.input).toEqual({ ...asked, zoom: false, bringsIntoView: true })
    expect(await shown()).toEqual({ elements: 56, showing: true, paintedNothing: false, plan: null })

    await machine.sync({ instances: [] })
    expect(await shown()).toEqual({ elements: 56, showing: false, paintedNothing: false, plan: null })
    await expect(showing.showInModel(ANNA, projectId, { ...clear, again: randomUUID() })).rejects.toMatchObject({ status: 404 })
  })

  it('moves the person’s view for an agent only when it asks for zoom, and only on a connector that reads it', async () => {
    const machine = await machineOf(ANNA)
    await connection.linkModel(ANNA, projectId, KEY, { shares: true })
    const groups = [{ color: '#d92d20', guids: [DOOR], ifcGlobalIds: [] }]
    const byAgent = (asked: Parameters<typeof showing.showInModel>[2]) =>
      runAsActingSession(ANNA, () => showing.showInModel(ANNA, projectId, asked), 'agent', { turn: { conversationId: 'c', answerMessageId: randomUUID(), focus: null, kind: null } })
    const [, zoomed] = await Promise.all([
      byAgent({ mode: 'highlight', groups, zoom: true, window: '3d' }),
      machine.work(() => completed({ shown: 1, found: 1, notFound: [], window: '3d', zoomed: true })),
    ])
    expect(zoomed.input).toEqual({ mode: 'highlight', groups, zoom: true, window: '3d', bringsIntoView: true })

    const [, older] = await Promise.all([
      byAgent({ mode: 'highlight', groups }),
      machine.sync({ waitSeconds: 10, accepts: [] }).then(async ({ call }) => {
        await machine.answer(call?.id ?? '', completed({ shown: 1, found: 1, notFound: [] }))
        return call
      }),
    ])
    expect(older?.input).toEqual({ mode: 'highlight', groups, zoom: false })

    const [windowOnly, stayed] = await Promise.all([
      byAgent({ mode: 'highlight', groups, window: '3d' }),
      machine.sync({ waitSeconds: 10, accepts: [] }).then(async ({ call }) => {
        await machine.answer(call?.id ?? '', completed({ shown: 1, found: 1, notFound: [] }))
        return call
      }),
    ])
    expect(stayed?.input).toEqual({ mode: 'highlight', groups, zoom: false })
    expect(windowOnly).toMatchObject({ windowNote: WINDOW_WITHOUT_ZOOM })
  })

  it('keeps an answer whose elements wait on another story as one to show, not one to end', async () => {
    const machine = await machineOf(ANNA)
    await connection.linkModel(ANNA, projectId, KEY, { shares: true })
    const answerId = randomUUID()
    const groups = [{ color: '#d92d20', guids: [DOOR], ifcGlobalIds: [] }]
    await Promise.all([
      runAsActingSession(ANNA, () => showing.showInModel(ANNA, projectId, { mode: 'highlight', groups, zoom: true }), 'agent', {
        turn: { conversationId: 'c', answerMessageId: answerId, focus: null, kind: null },
      }),
      machine.work(() => completed({ shown: 0, found: 2, onOtherStories: { 2: 2 }, notFound: [], window: 'plan' })),
    ])
    expect(await showing.getShown(ANNA, projectId, answerId)).toEqual({ elements: 2, showing: false, paintedNothing: true, plan: null })
  })

  it('ends the highlight of an earlier answer once the agent opens another view, and never its own', async () => {
    const machine = await machineOf(ANNA)
    await connection.linkModel(ANNA, projectId, KEY, { shares: true })
    const [first, second] = [randomUUID(), randomUUID()]
    const during = <Result>(answerMessageId: string, act: () => Promise<Result>) =>
      runAsActingSession(ANNA, act, 'agent', { turn: { conversationId: 'c', answerMessageId, focus: null, kind: null } })
    const fit = { view: 'call' as const, name: 'navigator_fit_in_window', arguments: {}, pageToken: null }
    const opened = () => machine.work(() => completed({ answer: { success: true }, nextPageToken: null, screen: true }))
    const groups = [{ color: '#d92d20', guids: [DOOR], ifcGlobalIds: [] }]
    await Promise.all([
      during(first, () => showing.showInModel(ANNA, projectId, { mode: 'highlight', groups, zoom: true })),
      machine.work(() => completed({ shown: 1, notFound: [] })),
    ])
    const [told] = await Promise.all([during(first, () => model.readModel(ANNA, projectId, fit)), opened()])
    expect(told).toMatchObject({ answer: { success: true }, next: expect.stringContaining('Look') })
    expect(await showing.getShown(ANNA, projectId, first)).toMatchObject({ showing: true })

    const [, cleared] = await Promise.all([
      during(second, () => model.readModel(ANNA, projectId, fit)),
      opened().then(() => machine.work(() => completed({ shown: 0, notFound: [] }))),
    ])
    expect(cleared).toMatchObject({ kind: 'show', input: { mode: 'highlight', groups: [], zoom: false } })
    expect(await showing.getShown(ANNA, projectId, first)).toMatchObject({ showing: false })
  })

  it('keeps the elements an agent read for its answer to show from it, and never over what the answer showed itself', async () => {
    const machine = await machineOf(ANNA)
    await connection.linkModel(ANNA, projectId, KEY, { shares: true })
    const [read, showed] = [randomUUID(), randomUUID()]
    const during = <Result>(answerMessageId: string, act: () => Promise<Result>) =>
      runAsActingSession(ANNA, act, 'agent', { turn: { conversationId: 'c', answerMessageId, focus: null, kind: null } })
    const rows = [{ guid: DOOR, type: 'Zone', elementId: 'E02.09', story: 2, values: {} }]
    const answered = () => machine.work(() => completed({ rows, total: 1, columns: [], unknownColumns: [] }))
    const asked = (input: CadReadInput) => cadReadInputSchema.parse(input) as CadModelRead
    await Promise.all([during(read, () => model.readModel(ANNA, projectId, asked({ view: 'elements', types: ['Zone'] }))), answered()])
    expect(await showing.getShown(ANNA, projectId, read)).toEqual({ elements: 1, showing: false, paintedNothing: false, plan: null })
    const [, again] = await Promise.all([showing.showInModel(ANNA, projectId, { mode: 'highlight', groups: [], zoom: true, again: read }), machine.work(() => completed({ shown: 1, found: 1, notFound: [] }))])
    expect(again.input).toMatchObject({ mode: 'highlight', groups: [{ guids: [DOOR] }], bringsIntoView: true })

    const groups = [{ color: '#d92d20', guids: [DOOR], ifcGlobalIds: [] }]
    await Promise.all([during(showed, () => showing.showInModel(ANNA, projectId, { mode: 'highlight', groups })), machine.work(() => completed({ shown: 1, found: 1, notFound: [] }))])
    await Promise.all([during(showed, () => model.readModel(ANNA, projectId, asked({ view: 'elements', types: ['Zone'] }))), answered()])
    expect(await showing.getShown(ANNA, projectId, showed)).toMatchObject({ elements: 1, showing: true })

    const chosen = randomUUID()
    await Promise.all([during(chosen, () => model.readModel(ANNA, projectId, asked({ view: 'elements', selected: true }))), answered()])
    expect(await showing.getShown(ANNA, projectId, chosen)).toMatchObject({ elements: 0 })
  })

  it('shows elements of the filed model by their IFC ids to a person who may only read, and says what the open one lacks', async () => {
    const { requireProjectAccess } = await import('@/lib/authz/projects')
    vi.mocked(requireProjectAccess).mockClear()
    const machine = await machineOf(ANNA)
    await connection.linkModel(ANNA, projectId, KEY, { shares: true })
    const groups = [{ color: '#d92d20', guids: [], ifcGlobalIds: ['2O2Fr$t4X7Zf8NOew3AAAA'] }]
    const [told, call] = await Promise.all([
      showing.showInModel(ANNA, projectId, { projectKey: KEY, mode: 'highlight', groups, zoom: true, window: '3d' }),
      machine.work(() => completed({ shown: 0, notFound: 1 })),
    ])
    expect(call.input).toMatchObject({ groups, window: '3d', bringsIntoView: true })
    expect(told).toEqual({ shown: 0, notFound: 1 })
    expect(new Set(vi.mocked(requireProjectAccess).mock.calls.map(([, , permission]) => permission))).toEqual(new Set(['project:view']))
  })
})
