/**
 * @vitest-environment node
 *
 *   bash scripts/rls-test-db.sh --only bff/tasks/run-order.integration.spec.ts
 */

import { sql } from 'drizzle-orm'
import { RUN_REFUSED_BECAUSE } from './run-refusals'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const managers = vi.hoisted(() => vi.fn(async (): Promise<string[]> => []))
vi.mock('@/lib/sharing/project-managers', () => ({ projectManagers: managers }))

const url = process.env.TEST_DATABASE_URL
const STAMP = Date.now()
const ORG = `org_run_order_${STAMP}`
const OTHER = `org_run_order_other_${STAMP}`

describe('the suite is not silently skipped in CI', () => {
  it('has a database to run against', () => {
    if (!process.env.RLS_SUITE_REQUIRED) return
    expect(url, 'TEST_DATABASE_URL is unset while RLS_SUITE_REQUIRED is set').toBeTruthy()
  })
})

describe.skipIf(!url)('the runs of one automation against Postgres', () => {
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let repo: typeof import('./repository')
  let tasks: typeof import('./service')
  let inbox: typeof import('@/lib/inbox/service')
  let projectId = ''

  const inTenant = <T>(run: () => Promise<T>, organizationId = ORG): Promise<T> => withTenant({ organizationId }, run)
  const idOf = async (query: ReturnType<typeof sql>): Promise<string> => {
    const rows = await inTenant(() => db.execute<{ id: string }>(query))
    return String(Array.from(rows)[0]?.id)
  }
  const automation = () =>
    idOf(sql`
      INSERT INTO task_definitions (organization_id, project_id, kind, title, plan, requester_user_id, trigger, enabled, schedule_cron, schedule_timezone)
      VALUES (${ORG}, ${projectId}::uuid, 'chat', 'Wochencheck', '{"prompt":"p","skill":{},"dataSources":null}'::jsonb, 'user_1', 'schedule', true, '0 7 * * *', 'Europe/Vienna')
      RETURNING id`)
  const run = (definitionId: string, status: string, createdAt: string) =>
    idOf(sql`
      INSERT INTO task_runs (organization_id, project_id, definition_id, kind, title, plan, skill_snapshot, status, requester_user_id, trigger, created_at)
      VALUES (${ORG}, ${projectId}::uuid, ${definitionId}::uuid, 'chat', 'Wochencheck', '{"prompt":"p","skill":{},"dataSources":null}'::jsonb, '{}'::jsonb, ${status}, 'user_1', 'schedule', ${createdAt}::timestamptz)
      RETURNING id`)

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    withTenant = (await import('@/lib/db/tenant-context')).withTenant
    db = (await import('@/lib/db')).getDb()
    repo = await import('./repository')
    tasks = await import('./service')
    inbox = await import('@/lib/inbox/service')
    projectId = await idOf(sql`
      INSERT INTO projects (organization_id, name, created_by, collection_name)
      VALUES (${ORG}, 'Seestadt', 'user_1', ${`proj_order_${STAMP}`}) RETURNING id`)
  })

  afterAll(async () => {
    const { withPlatformAccess } = await import('@/lib/db/tenant-context')
    await withPlatformAccess('test teardown', async () => {
      await db.execute(sql`DELETE FROM inbox_items WHERE organization_id = ${ORG}`)
      await db.execute(sql`DELETE FROM task_runs WHERE organization_id = ${ORG}`)
      await db.execute(sql`DELETE FROM task_definitions WHERE organization_id = ${ORG}`)
      await db.execute(sql`DELETE FROM projects WHERE organization_id = ${ORG}`)
    })
    const { closeDb } = await import('@/lib/db')
    await closeDb()
  })

  it.each([
    ['queued', true],
    ['running', true],
    ['waiting', false],
    ['succeeded', false],
    ['failed', false],
    ['skipped', false],
  ])('a %s run holds back the next one: %s', async (status, inProgress) => {
    const id = await automation()
    await run(id, status, '2026-12-01T07:00:00Z')
    expect(await inTenant(() => repo.hasRunInProgress(id, ORG))).toBe(inProgress)
  })

  it('neither another automation nor another organization sees that run', async () => {
    const id = await automation()
    await run(id, 'running', '2026-12-01T07:00:00Z')
    expect(await inTenant(() => repo.hasRunInProgress(id, OTHER), OTHER)).toBe(false)
    const other = await automation()
    expect(await inTenant(() => repo.hasRunInProgress(other, ORG))).toBe(false)
  })

  it('answers the last run of each automation, or the last one that kept a basis, and no other organization’s', async () => {
    const [often, once, never] = [await automation(), await automation(), await automation()]
    const based = await run(often, 'succeeded', '2026-12-01T07:00:00Z')
    await inTenant(() => db.execute(sql`UPDATE task_runs SET plan = plan || '{"groundingSnapshot":{"documents":[],"guidelines":[]}}'::jsonb WHERE id = ${based}::uuid`))
    await run(often, 'failed', '2026-12-02T07:00:00Z')
    const skipped = await run(often, 'skipped', '2026-12-03T07:00:00Z')
    const only = await run(once, 'failed', '2026-10-01T07:00:00Z')
    const last = async (options = {}, organizationId = ORG) =>
      (await inTenant(() => repo.listLastRuns(organizationId, [often, once, never], options), organizationId)).map(({ id }) => id).sort()

    expect(await last()).toEqual([skipped, only].sort())
    expect(await last({ grounded: true })).toEqual([based])
    expect(await last({}, OTHER)).toEqual([])
  })

  it('a missed start is told once, by the schedule alone, until a run succeeds', async () => {
    const id = await automation()
    const owner = `user_told_${STAMP}`
    const missed = async () => {
      const runId = await run(id, 'error', new Date().toISOString())
      const row = await inTenant(() => repo.findRunById(runId))
      await inTenant(() => tasks.announceScheduledRunNotStarted({ ...row!, requesterUserId: owner }))
    }
    const notices = async () =>
      Array.from(await inTenant(() => db.execute<{ open: boolean }>(sql`SELECT resolved_at IS NULL AS open FROM inbox_items WHERE organization_id = ${ORG} AND recipient_user_id = ${owner} ORDER BY created_at`))).map(({ open }) => open)

    await run(id, 'error', '2026-12-01T07:00:00Z')
    await missed()
    expect(await notices()).toEqual([true])
    await run(id, 'skipped', '2026-12-02T07:00:00Z')
    await missed()
    expect(await notices()).toEqual([true])
    await inTenant(() => inbox.resolveInboxItemsOfMatter({ organizationId: ORG, types: ['task_run.failed'], matterKey: `task:${id}` }))
    await missed()
    expect(await notices()).toEqual([false, true])
  })
  it('the managers of the project hear once that the creator has left, and it is settled for all of them together', async () => {
    const id = await automation()
    const missed = async () => {
      const runId = await run(id, 'skipped', new Date().toISOString())
      const row = await inTenant(() => repo.findRunById(runId))
      await inTenant(() => tasks.announceScheduledRunNotStarted({ ...row!, error: RUN_REFUSED_BECAUSE.requesterLeft }))
    }
    const open = async () =>
      Array.from(await inTenant(() => db.execute<{ who: string }>(sql`SELECT recipient_user_id AS who FROM inbox_items WHERE organization_id = ${ORG} AND matter_key = ${`task:${id}`} AND resolved_at IS NULL ORDER BY who`))).map(({ who }) => who)

    managers.mockResolvedValue(['user_lead'])
    await missed()
    managers.mockResolvedValue(['user_lead', 'user_new_lead'])
    await missed()
    await missed()
    expect(await open()).toEqual(['user_lead', 'user_new_lead'])

    await inTenant(() => inbox.resolveInboxItemsOfMatter({ organizationId: ORG, types: ['task_run.failed'], matterKey: `task:${id}` }))
    expect(await open()).toEqual([])
  })
})
