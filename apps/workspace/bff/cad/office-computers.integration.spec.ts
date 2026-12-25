/**
 * @vitest-environment node
 *
 * The computers of a whole office, and what ending one stops, against a REAL Postgres through the restricted runtime role:
 *
 *   scripts/rls-test-db.sh --only bff/cad/office-computers.integration.spec.ts
 */

import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'
import { ORG_PERMISSIONS } from '@/lib/authz/permissions'
import type { CadSyncRequest } from './wire'

vi.mock('@/lib/authz/projects', () => ({ requireProjectAccess: vi.fn(async () => ({ role: 'project-editor' })) }))
const projectsHolding = vi.fn(async (_session: unknown, projects: readonly { id: string }[]) => [...projects])
vi.mock('@/lib/projects/service', async (importOriginal) => ({ ...(await importOriginal<object>()), projectsHolding }))
vi.mock('@/lib/auth/person', () => ({ resolvePerson: vi.fn(async () => ({ name: 'Ben Huber', email: null, organizationName: 'Berger Architekten' })) }))
vi.mock('@/lib/sharing/directory', () => ({
  loadOrganizationDirectory: async (org: string) => new Map((org === ORG ? ['user_anna', 'user_ben', 'user_cleo', 'user_emil'] : ['user_dora']).map((userId) => [userId, { userId, name: `Name of ${userId}` }])),
}))
const membershipNow = vi.fn(async (_person: { userId: string }): Promise<'member' | 'left' | 'unknown'> => 'member')
vi.mock('@/lib/auth/pinned-session', () => ({ membershipNow }))
const recordAuditEvent = vi.fn(async (_event: { action: string }) => undefined)
vi.mock('@/lib/audit/service', async (importOriginal) => ({ ...(await importOriginal<object>()), recordAuditEvent }))
vi.mock('./live', async (importOriginal) => ({ ...(await importOriginal<object>()), tellPerson: vi.fn(async () => undefined) }))

const url = process.env.TEST_DATABASE_URL
const ORG = `org_computers_${Date.now()}`
const KEY = 'a'.repeat(64)
const sessionOf = (userId: string, organizationId: string, permissions: string[] = []) =>
  ({ userId, organizationId, email: undefined, featureFlags: ['cad-connector'], permissions }) as Partial<AuthorizedSession> as AuthorizedSession
const ANNA = sessionOf('user_anna', ORG, [ORG_PERMISSIONS.membersManage])
const BEN = sessionOf('user_ben', ORG)
const CLEO = sessionOf('user_cleo', ORG)
const ELSEWHERE = sessionOf('user_dora', `${ORG}_other`, [ORG_PERMISSIONS.membersManage])

describe.skipIf(!url)('the connected computers of an office, against Postgres', () => {
  let connection: typeof import('./connection-service')
  let connector: typeof import('./connector-service')
  let office: typeof import('./office-computers')
  let ending: typeof import('./device-ending')
  let model: typeof import('./model-service')
  let changing: typeof import('./change-service')
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let projectId = ''

  const execute = async <T>(session: AuthorizedSession, query: ReturnType<typeof sql>): Promise<T[]> =>
    (await withTenant({ organizationId: session.organizationId, userId: session.userId }, () => db.execute(query))) as unknown as T[]
  const enroll = (code: string, deviceModel: string | null = 'Lenovo ThinkPad X1') =>
    connector.enroll({ code, deviceName: 'WIN-7RV6V9CBM0T', platform: 'windows', deviceModel, connectorVersion: '0.1.0', telemetry: 'on' })

  async function machineOf(session: AuthorizedSession) {
    const { code } = await connection.createCode(session)
    const { token } = await enroll(code)
    const request = new Request('https://office.test', { headers: { authorization: `Bearer ${token}` } })
    const instance = {
      instanceId: randomUUID(), projectName: 'Haus', projectKey: KEY, projectKind: 'solo' as const, archicadVersion: '29', tapirVersion: '3.0.0',
      warning: null, modelRevision: '1', selection: null, waiting: null, highlighted: false, stateHash: null,
    }
    const sync = async (over: Partial<CadSyncRequest> = {}) =>
      connector.sync(
        await connector.requireDevice(request),
        { protocol: 1, connectorVersion: '0.1.0', busy: false, workingOn: [], waitSeconds: 0, problems: [], accepts: [], telemetry: 'on', instances: [instance], ...over },
        new AbortController().signal
      )
    await sync()
    const id = (await connector.requireDevice(request)).id
    return { id, code, token, request, sync }
  }

  const change = { title: 'Türen', properties: [{ guid: KEY.slice(0, 8), property: 'P', value: 'V' }], steps: [], cautions: [], leftOut: [], replaces: [], numbering: [], sets: [] }

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    vi.stubEnv('REDIS_URL', '')
    withTenant = (await import('@/lib/db/tenant-context')).withTenant
    db = (await import('@/lib/db')).getDb()
    connection = await import('./connection-service')
    connector = await import('./connector-service')
    office = await import('./office-computers')
    ending = await import('./device-ending')
    model = await import('./model-service')
    changing = await import('./change-service')
    const [project] = await execute<{ id: string }>(
      ANNA,
      sql`INSERT INTO projects (organization_id, name, created_by, collection_name) VALUES (${ORG}, 'Lindengasse', ${ANNA.userId}, ${`c_${randomUUID()}`}) RETURNING id`
    )
    projectId = project.id
  })
  beforeEach(async () => {
    for (const session of [ANNA, BEN, CLEO, ELSEWHERE]) {
      for (const table of ['cad_calls', 'cad_changes', 'cad_project_links', 'cad_devices']) await execute(session, sql`DELETE FROM ${sql.identifier(table)}`)
    }
    membershipNow.mockReset().mockResolvedValue('member')
    recordAuditEvent.mockClear()
    projectsHolding.mockImplementation(async (_session, projects) => [...projects])
  })
  afterAll(() => vi.unstubAllEnvs())

  it('lists every computer of the office with its person and project, and no secret', async () => {
    const machine = await machineOf(BEN)
    await machineOf(CLEO)
    await machineOf(ELSEWHERE)
    await connection.linkModel(BEN, projectId, KEY, { shares: true })
    await connection.createCode(ANNA)
    const { computers, notConnected } = await office.listOfficeComputers(ANNA)
    expect(notConnected).toEqual([{ id: 'user_anna', name: 'Name of user_anna' }, { id: 'user_emil', name: 'Name of user_emil' }])
    expect(computers.map(({ person }) => person.id).sort()).toEqual([BEN.userId, CLEO.userId])
    expect(computers.find(({ id }) => id === machine.id)).toMatchObject({
      person: { name: `Name of ${BEN.userId}` }, mine: false, model: 'Lenovo ThinkPad X1', platform: 'windows', name: 'WIN-7RV6V9CBM0T', live: true, version: expect.stringMatching(/^\d/), newerVersion: null,
      projects: [{ id: projectId, name: 'Lindengasse' }], hiddenProjects: 0, cadVersions: ['29'],
    })
    expect(JSON.stringify(computers)).not.toContain('credential')
  })

  it('shows a computer whose connector updated itself at the older version its installer brought', async () => {
    const machine = await machineOf(BEN)
    await machine.sync({ connectorVersion: '0.1.0.148', addonVersion: '0.1.0.140' })
    const { computers } = await office.listOfficeComputers(ANNA)
    expect(computers.find(({ id }) => id === machine.id)?.version).toBe('0.1.0.140')
    await machine.sync({ connectorVersion: '0.1.0.148', addonVersion: '0.1.0.148' })
    expect((await office.listOfficeComputers(ANNA)).computers.find(({ id }) => id === machine.id)?.version).toBe('0.1.0.148')
  })

  it('counts a project the manager may not open instead of naming it', async () => {
    await machineOf(BEN)
    await connection.linkModel(BEN, projectId, KEY, { shares: true })
    projectsHolding.mockResolvedValue([])
    expect(await office.listOfficeComputers(ANNA)).toMatchObject({ computers: [{ projects: [], hiddenProjects: 1 }] })
  })

  it('shows and ends nothing for a member who does not manage people, nor for another office', async () => {
    const machine = await machineOf(BEN)
    await expect(office.listOfficeComputers(CLEO)).rejects.toMatchObject({ status: 403 })
    await expect(office.endOfficeComputer(CLEO, machine.id)).rejects.toMatchObject({ status: 403 })
    await expect(office.endOfficeComputer(ELSEWHERE, machine.id)).rejects.toMatchObject({ status: 404 })
    expect(await execute(CLEO, sql`SELECT id FROM cad_office_devices(false)`)).toHaveLength(0)
    expect(await execute(ELSEWHERE, sql`SELECT id FROM cad_office_devices(true) WHERE id = ${machine.id}`)).toHaveLength(0)
    expect((await machine.sync()).call).toBeNull()
  })

  it('kills the credential at once, writes it down, and leaves the other computers alone', async () => {
    const stolen = await machineOf(BEN)
    const other = await machineOf(BEN)
    await office.endOfficeComputer(ANNA, stolen.id)
    await expect(stolen.sync()).rejects.toMatchObject({ status: 401 })
    expect((await other.sync()).call).toBeNull()
    expect(recordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: ORG, action: 'cad.device.ended', targetId: stolen.id, actor: { userId: ANNA.userId, email: ANNA.email },
        metadata: { because: 'office', personId: BEN.userId, name: 'WIN-7RV6V9CBM0T', platform: 'windows' },
      })
    )
  })

  it('answers a request that was already waiting with the end, long before its time is up', async () => {
    const stolen = await machineOf(BEN)
    const waiting = expect(stolen.sync({ waitSeconds: 25 })).rejects.toMatchObject({ status: 401 })
    await new Promise((resolve) => setTimeout(resolve, 200))
    await office.endOfficeComputer(ANNA, stolen.id)
    await waiting
  }, 15_000)

  it('never hands out a question or a change that was on its way', async () => {
    const stolen = await machineOf(BEN)
    await connection.linkModel(BEN, projectId, KEY, { shares: true })
    const queued = () => execute<{ kind: string }>(BEN, sql`SELECT kind FROM cad_calls WHERE status = 'queued'`)
    const [change1] = await execute<{ id: string }>(
      BEN,
      sql`INSERT INTO cad_changes (organization_id, user_id, project_id, project_key, cad_project_name, title, input, basis, changes)
        VALUES (${ORG}, ${BEN.userId}, ${projectId}, ${KEY}, 'Haus', 'Türen', ${JSON.stringify(change)}::jsonb, ${KEY}, '[]'::jsonb) RETURNING id`
    )
    const asked = [
      expect(model.readModel(BEN, projectId, { view: 'overview' })).rejects.toMatchObject({ status: 503 }),
      expect(changing.applyChange(BEN, projectId, change1.id)).rejects.toMatchObject({ status: 503, details: { changed: 'none' } }),
    ]
    await vi.waitFor(async () => expect(await queued()).toHaveLength(2))
    await office.endOfficeComputer(ANNA, stolen.id)
    await Promise.all(asked)
    expect(await execute(BEN, sql`SELECT id FROM cad_calls`)).toHaveLength(0)
    expect(await execute(BEN, sql`SELECT status FROM cad_changes`)).toEqual([{ status: 'previewed' }])
    await expect(model.readModel(BEN, projectId, { view: 'overview' })).rejects.toMatchObject({ status: 409, details: { reason: 'no_model' } })
  })

  it('takes no answer to a call the computer already held', async () => {
    const stolen = await machineOf(BEN)
    await connection.linkModel(BEN, projectId, KEY, { shares: true })
    const reading = expect(model.readModel(BEN, projectId, { view: 'overview' })).rejects.toBeTruthy()
    const { call } = await stolen.sync({ waitSeconds: 10 })
    const device = await connector.requireDevice(stolen.request)
    await office.endOfficeComputer(ANNA, stolen.id)
    await expect(connector.acceptResult(device, call?.id ?? '', { outcome: 'completed', result: { forged: true } })).rejects.toMatchObject({ status: 404 })
    await reading
  })

  it('puts a computer that was installed anew in the place of its earlier connection, and leaves every other one', async () => {
    const seenLongAgo = async (id: string) =>
      execute(BEN, sql`UPDATE cad_devices SET last_seen_at = now() - interval '1 hour' WHERE id = ${id}`)
    const [before, stillOn, elsewhere, colleague] = [await machineOf(BEN), await machineOf(BEN), await machineOf(BEN), await machineOf(CLEO)]
    await seenLongAgo(before.id)
    await seenLongAgo(elsewhere.id)
    await execute(BEN, sql`UPDATE cad_devices SET name = 'NB-0417' WHERE id = ${elsewhere.id}`)
    await execute(CLEO, sql`UPDATE cad_devices SET last_seen_at = now() - interval '1 hour'`)
    const anew = await machineOf(BEN)
    const { computers } = await office.listOfficeComputers(ANNA)
    expect(computers.map(({ id }) => id).sort()).toEqual([stillOn.id, elsewhere.id, colleague.id, anew.id].sort())
    await expect(before.sync()).rejects.toMatchObject({ status: 401 })
    expect(recordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'cad.device.ended', targetId: before.id, metadata: expect.objectContaining({ because: 'again' }) })
    )
  })

  it('lets the computer back in only with a code its person makes afterwards', async () => {
    const stolen = await machineOf(BEN)
    const { code: madeBefore } = await connection.createCode(BEN)
    await office.endOfficeComputer(ANNA, stolen.id)
    for (const old of [stolen.code, stolen.token, madeBefore]) await expect(enroll(old)).rejects.toMatchObject({ status: 401 })
    const { code } = await connection.createCode(BEN)
    expect((await enroll(code)).token).toBeTruthy()
  })

  it('ends the computers of somebody who left, as soon as one calls and by itself for one that is off', async () => {
    const calling = await machineOf(BEN)
    const off = await machineOf(BEN)
    const stays = await machineOf(CLEO)
    membershipNow.mockImplementation(async ({ userId }) => (userId === BEN.userId ? 'left' : 'member'))
    await expect(calling.sync()).rejects.toMatchObject({ status: 401 })
    expect((await office.listOfficeComputers(ANNA)).computers.map(({ id }) => id)).toEqual([stays.id])

    membershipNow.mockResolvedValue('member')
    await expect(off.sync()).rejects.toMatchObject({ status: 401 })
    const again = await machineOf(BEN)
    membershipNow.mockImplementation(async ({ userId }) => (userId === BEN.userId ? 'left' : 'member'))
    await ending.sweepLeaversDevices()
    membershipNow.mockResolvedValue('member')
    await expect(again.sync()).rejects.toMatchObject({ status: 401 })
    expect((await stays.sync()).call).toBeNull()
    expect(recordAuditEvent).toHaveBeenLastCalledWith(expect.objectContaining({ actor: { userId: 'system:cad_devices' }, metadata: expect.objectContaining({ because: 'left' }) }))
  })

  it.each([
    ['asks for work', () => import('@/app/api/cad/connector/sync/route')],
    ['answers a question', () => import('@/app/api/cad/connector/calls/[callId]/result/route')],
    ['hands over an exported file', () => import('@/app/api/cad/connector/calls/[callId]/file/route')],
    ['asks what a copy still lacks', () => import('@/app/api/cad/connector/states/missing/route')],
    ['sends the pieces of a copy', () => import('@/app/api/cad/connector/states/pieces/route')],
    ['sends a copy', () => import('@/app/api/cad/connector/states/route')],
  ])('turns away the computer of somebody who left when it %s', async (_, door) => {
    const machine = await machineOf(BEN)
    const knock = async (): Promise<number> => {
      const { POST } = (await door()) as { POST: (request: Request, context: object) => Promise<Response> }
      const request = new Request('https://office.test', { method: 'POST', body: '{}', headers: { authorization: `Bearer ${machine.token}`, 'content-type': 'application/json' } })
      return (await POST(request, { params: Promise.resolve({ callId: randomUUID() }) })).status
    }
    expect(await knock()).not.toBe(401)
    membershipNow.mockImplementation(async ({ userId }) => (userId === BEN.userId ? 'left' : 'member'))
    expect(await knock()).toBe(401)
    expect((await office.listOfficeComputers(ANNA)).computers).toEqual([])
  })

  it('keeps a computer while the directory of members cannot be asked', async () => {
    const machine = await machineOf(BEN)
    membershipNow.mockResolvedValue('unknown')
    expect((await machine.sync()).call).toBeNull()
  })
})
