/**
 * @vitest-environment node
 *
 * What computers tell of their updates, and what the platform says of versions, against a REAL Postgres through the restricted runtime role:
 *
 *   scripts/rls-test-db.sh --only bff/cad/update-outcomes.integration.spec.ts
 */

import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'
import { ORG_PERMISSIONS } from '@/lib/authz/permissions'
import type { CadUpdateTold } from './update-wire'
import type { CadSyncRequest } from './wire'

vi.mock('@/lib/authz/projects', () => ({ requireProjectAccess: vi.fn(async () => ({ role: 'project-editor' })) }))
vi.mock('@/lib/auth/person', () => ({ resolvePerson: vi.fn(async () => ({ name: 'Ben Huber', email: null, organizationName: 'Berger Architekten' })) }))
vi.mock('@/lib/sharing/directory', () => ({
  loadOrganizationDirectory: async (org: string) => new Map((org === ORG ? ['user_anna', 'user_ben', 'user_cleo'] : ['user_dora']).map((userId) => [userId, { userId, name: `Name of ${userId}` }])),
}))
vi.mock('@/lib/auth/pinned-session', () => ({ membershipNow: vi.fn(async () => 'member') }))
vi.mock('@/lib/audit/service', async (importOriginal) => ({ ...(await importOriginal<object>()), recordAuditEvent: vi.fn(async () => undefined) }))
vi.mock('./live', async (importOriginal) => ({ ...(await importOriginal<object>()), tellPerson: vi.fn(async () => undefined) }))
const captureServer = vi.fn()
vi.mock('@/lib/analytics/posthog-server', async (importOriginal) => ({ ...(await importOriginal<object>()), captureServer }))

const url = process.env.TEST_DATABASE_URL
const ORG = `org_updates_${Date.now()}`
const KEY = 'b'.repeat(64)
const VERSION = `0.1.0.${Date.now() % 1_000_000}`
const sessionOf = (userId: string, organizationId: string, permissions: string[] = []) =>
  ({ userId, organizationId, email: undefined, featureFlags: ['cad-connector'], permissions }) as Partial<AuthorizedSession> as AuthorizedSession
const ANNA = sessionOf('user_anna', ORG, [ORG_PERMISSIONS.membersManage])
const BEN = sessionOf('user_ben', ORG)
const CLEO = sessionOf('user_cleo', ORG)
const ELSEWHERE = sessionOf('user_dora', `${ORG}_other`, [ORG_PERMISSIONS.membersManage])
const ACTOR = { userId: 'user_platform', email: 'operator@example.test' }

const updateEvents = (): { event: string }[] =>
  captureServer.mock.calls.map(([event]) => event as { event: string }).filter(({ event }) => event.startsWith('cad_update_'))
const told = (outcome: CadUpdateTold['outcome'], at: string, reason: string | null = null): CadUpdateTold => ({ version: VERSION, part: 'connector', outcome, reason, at })

describe.skipIf(!url)('updates of the connector, against Postgres', () => {
  let connection: typeof import('./connection-service')
  let connector: typeof import('./connector-service')
  let office: typeof import('./office-computers')
  let rules: typeof import('./release-rules')
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let db: ReturnType<typeof import('@/lib/db').getDb>

  const execute = async <T>(session: AuthorizedSession, query: ReturnType<typeof sql>): Promise<T[]> =>
    (await withTenant({ organizationId: session.organizationId, userId: session.userId }, () => db.execute(query))) as unknown as T[]
  const updatesSeenBy = async (session: AuthorizedSession) =>
    (await execute<{ outcome: string }>(session, sql`SELECT outcome FROM cad_device_updates ORDER BY happened_at`)).map(({ outcome }) => outcome)

  async function machineOf(session: AuthorizedSession) {
    const { code } = await connection.createCode(session)
    const { token } = await connector.enroll({ code, deviceName: 'WIN-7RV6V9CBM0T', platform: 'windows', deviceModel: null, connectorVersion: '0.1.0', telemetry: 'on' })
    const request = new Request('https://office.test', { headers: { authorization: `Bearer ${token}` } })
    const instance = {
      instanceId: randomUUID(), projectName: 'Haus', projectKey: KEY, projectKind: 'solo' as const, archicadVersion: '29', tapirVersion: '3.0.0',
      warning: null, modelRevision: '1', selection: null, waiting: null, highlighted: false, stateHash: null,
    }
    const sync = async (over: Partial<CadSyncRequest> = {}) =>
      connector.sync(
        await connector.requireDevice(request),
        { protocol: 1, connectorVersion: '0.1.0', busy: true, workingOn: [], waitSeconds: 0, problems: [], accepts: ['update'], instances: [instance], telemetry: 'on', ...over },
        new AbortController().signal
      )
    await sync()
    return { id: (await connector.requireDevice(request)).id, sync }
  }

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    vi.stubEnv('REDIS_URL', '')
    vi.stubEnv('CAD_RELEASE_URL', '')
    withTenant = (await import('@/lib/db/tenant-context')).withTenant
    db = (await import('@/lib/db')).getDb()
    connection = await import('./connection-service')
    connector = await import('./connector-service')
    office = await import('./office-computers')
    rules = await import('./release-rules')
  })
  beforeEach(async () => {
    for (const session of [ANNA, BEN, CLEO, ELSEWHERE]) {
      for (const table of ['cad_device_updates', 'cad_calls', 'cad_project_links', 'cad_devices']) await execute(session, sql`DELETE FROM ${sql.identifier(table)}`)
    }
    captureServer.mockClear()
  })
  afterAll(() => vi.unstubAllEnvs())

  it('keeps each outcome a computer tells once, however often it comes, and counts it for the office without a person', async () => {
    const machine = await machineOf(BEN)
    await machine.sync({ machineUpdates: 'automatic', updates: [told('staged', '2026-12-24T09:00:00Z')] })
    await machine.sync({ machineUpdates: 'automatic', updates: [told('staged', '2026-12-24T09:00:00Z')] })

    expect(await updatesSeenBy(BEN)).toEqual(['staged'])
    expect(updateEvents()).toEqual([
      expect.objectContaining({
        event: 'cad_update_staged',
        distinctId: BEN.userId,
        organizationId: ORG,
        properties: expect.objectContaining({ version: VERSION, from_version: '0.1.0', part: 'connector', system: 'windows', reason: null, telemetry: 'on' }),
      }),
    ])
  })

  it.each([
    ['off', []],
    ['errors', ['cad_update_failed', 'cad_update_rolled_back']],
  ] as const)('keeps every outcome for the office, and tells product analytics only what a computer whose IT set %s allows', async (telemetry, counted) => {
    const machine = await machineOf(BEN)
    const outcomes = [told('staged', '2026-12-24T09:00:00Z'), told('failed', '2026-12-24T09:30:00Z', 'sha256'), told('rolled_back', '2026-12-24T10:00:00Z', 'exits')]
    await machine.sync({ telemetry, updates: outcomes })

    expect(await updatesSeenBy(BEN)).toEqual(['staged', 'failed', 'rolled_back'])
    expect(updateEvents().map(({ event }) => event)).toEqual(counted)
  })

  it('tells product analytics only failures once the office chose errors, though the IT of the computer allows everything', async () => {
    const { saveOfficeReports } = await import('./office-reports')
    const manager = sessionOf('user_anna', ORG, [ORG_PERMISSIONS.settingsManage])
    const machine = await machineOf(BEN)
    await saveOfficeReports(manager, { level: 'errors' }, new Request('https://office.test'))
    try {
      captureServer.mockClear()
      await machine.sync({ telemetry: 'on', updates: [told('staged', '2026-12-24T09:00:00Z'), told('failed', '2026-12-24T09:30:00Z', 'sha256')] })
      expect(await updatesSeenBy(BEN)).toEqual(['staged', 'failed'])
      expect(updateEvents()).toEqual([expect.objectContaining({ event: 'cad_update_failed', properties: expect.objectContaining({ telemetry: 'errors' }) })])
    } finally {
      await saveOfficeReports(manager, { level: 'on' }, new Request('https://office.test'))
    }
  })

  it('shows the office what the IT of each computer set and the newest update it told of', async () => {
    const machine = await machineOf(BEN)
    await machine.sync({ machineUpdates: 'automatic', updates: [told('staged', '2026-12-24T09:00:00Z'), told('rolled_back', '2026-12-24T10:00:00Z', 'no_status')] })

    const { computers } = await office.listOfficeComputers(ANNA)
    expect(computers.find(({ id }) => id === machine.id)).toMatchObject({
      updatesBy: 'automatic',
      updatesItself: false,
      update: { version: VERSION, part: 'connector', outcome: 'rolled_back', reason: 'no_status', at: '2026-12-24T10:00:00.000Z' },
    })
  })

  it('keeps what one person’s computer told from another person and from another office', async () => {
    const machine = await machineOf(BEN)
    await machine.sync({ updates: [told('failed', '2026-12-24T09:00:00Z', 'sha256')] })

    expect(await updatesSeenBy(BEN)).toEqual(['failed'])
    expect(await updatesSeenBy(CLEO)).toEqual([])
    expect(await updatesSeenBy(ELSEWHERE)).toEqual([])
    expect((await office.listOfficeComputers(ELSEWHERE)).computers).toEqual([])
  })

  it('lets no office write what the platform says of a version', async () => {
    await expect(execute(ANNA, sql`INSERT INTO cad_release_versions (version, share, updated_by, updated_at) VALUES (${VERSION}, 0, 'user_anna', now())`)).rejects.toThrow()
  })

  it('rolls a version out to a share, and takes it back for good with its first reason', async () => {
    expect((await rules.setRolloutShare(VERSION, 30, ACTOR)).share).toBe(30)
    expect((await rules.releaseRules()).shares[VERSION]).toBe(30)

    const withdrawn = await rules.withdrawVersion(VERSION, 'it crashes on start', ACTOR)
    const again = await rules.withdrawVersion(VERSION, 'another reason', ACTOR)
    expect(again.withdrawnReason).toBe('it crashes on start')
    expect(again.withdrawnAt).toEqual(withdrawn.withdrawnAt)
    await expect(rules.setRolloutShare(VERSION, 100, ACTOR)).rejects.toThrow(/taken back/)

    const now = await rules.releaseRules()
    expect(now.withdrawn).toContain(VERSION)
    expect(now.shares[VERSION]).toBeUndefined()
  })
})
