/**
 * @vitest-environment node
 *
 * A worker that ends while it starts a run, against a real Postgres as `app_rw`. The agent host is a set of job
 * names that takes each once, as the real one does; a killed worker is a call that never returns.
 *
 *   bash scripts/rls-test-db.sh --only bff/scheduling/start-cut-short.integration.spec.ts
 */

import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BackgroundRunSubmission } from '@/lib/jobs/background-run'
import type { FireTaskDefinitionInput } from './scheduled-runs'

const host = vi.hoisted(() => ({
  jobs: new Map<string, string>(),
  unreachable: false,
  breaks: null as null | 'before it took the job' | 'after it took the job',
  workerEnds: null as null | 'before the host hears of it' | 'after the host took it',
}))
const engine = vi.hoisted(() => ({ repairs: [] as FireTaskDefinitionInput[], at: [] as Date[] }))
const NEVER = new Promise<never>(() => undefined)

vi.mock('@/lib/jobs/background-run', async () => {
  const { JobSubmitError, JobSubmitUnansweredError } = await import('@/lib/jobs/backend-client')
  return {
    submitBackgroundRun: async (run: BackgroundRunSubmission) => {
      if (host.workerEnds === 'before the host hears of it') return NEVER
      const jobId = String(run.jobId)
      if (host.breaks === 'before it took the job') throw new JobSubmitUnansweredError('socket closed')
      if (host.jobs.has(jobId)) throw new JobSubmitError('exists', 409)
      host.jobs.set(jobId, run.prompt)
      if (host.workerEnds === 'after the host took it') return NEVER
      if (host.breaks) throw new JobSubmitUnansweredError('socket closed')
      return { jobId, queued: false }
    },
  }
})
vi.mock('@/lib/jobs/backend-client', async (importActual) => ({
  ...(await importActual<typeof import('@/lib/jobs/backend-client')>()),
  fetchBackendJobOutcome: async (jobId: string) => {
    if (host.unreachable) throw new Error('agent host away')
    return host.jobs.has(jobId) ? { status: 'running', error: null, report: null, message: null } : null
  },
}))
vi.mock('@/lib/jobs-queue/orchestrator', () => ({
  hatchetClient: () => ({
    scheduled: {
      create: async (_name: string, { input, triggerAt }: { input: FireTaskDefinitionInput; triggerAt: Date }) => {
        if (input.starting_run_id) {
          engine.repairs.push(input)
          engine.at.push(triggerAt)
        }
        return { metadata: { id: crypto.randomUUID() } }
      },
      delete: async () => undefined,
    },
  }),
}))
vi.mock('@/lib/jobs/run-context', () => ({ resolveRunContext: async () => ({}) }))
vi.mock('@/lib/tasks/run-owner', () => ({ ownerGone: async () => null, ownersGone: async () => new Set() }))
vi.mock('@/lib/auth/pinned-session', () => ({ resolvePinnedRequesterSessionStrict: async (who: object) => who }))
vi.mock('@/lib/authz/project-membership', async (importActual) => ({ ...(await importActual<object>()), lookupSubjectMembership: async () => null }))
vi.mock('@/lib/workos/feature-flags', async (importActual) => ({
  ...(await importActual<object>()),
  isOrgFeatureEnabled: async () => true,
  isOrgFeatureEnabledStrict: async () => true,
}))
vi.mock('@/lib/analytics/posthog-server', () => ({ captureServer: () => true }))

const url = process.env.TEST_DATABASE_URL
const STAMP = Date.now()
const ORG = `org_cut_short_${STAMP}`
const DUE = new Date('2026-01-05T08:00:00.000Z')
const inMinutes = (minutes: number) => new Date(DUE.getTime() + minutes * 60_000)

describe('the suite is not silently skipped in CI', () => {
  it('has a database to run against', () => {
    if (!process.env.RLS_SUITE_REQUIRED) return
    expect(url, 'TEST_DATABASE_URL is unset while RLS_SUITE_REQUIRED is set').toBeTruthy()
  })
})

describe.skipIf(!url)('a start whose worker ends', () => {
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let withPlatformAccess: typeof import('@/lib/db/tenant-context').withPlatformAccess
  let scheduling: typeof import('./fire-definition')
  let projectId = ''

  const inTenant = <T>(run: () => Promise<T>): Promise<T> => withTenant({ organizationId: ORG }, run)

  async function automation(trigger: 'schedule' | 'once' = 'schedule'): Promise<string> {
    const [row] = await inTenant(() =>
      db.execute<{ id: string }>(sql`
        INSERT INTO task_definitions
          (organization_id, project_id, kind, title, plan, requester_user_id, trigger, enabled, schedule_cron, next_run_at, due_at)
        VALUES (${ORG}, ${projectId}::uuid, 'chat', 'Wochenbericht',
                ${JSON.stringify({ prompt: 'Schreib den Bericht', skill: {}, dataSources: null })}::jsonb,
                'user_1', ${trigger}, true, ${trigger === 'schedule' ? '0 8 * * 1' : null}, ${DUE.toISOString()}::timestamptz,
                ${trigger === 'once' ? DUE.toISOString() : null}::timestamptz)
        RETURNING id`),
    )
    return row!.id
  }

  const fire = (id: string, now = DUE, due = DUE) =>
    scheduling.fireTaskDefinition({ definition_id: id, organization_id: ORG, due_at: due.toISOString() }, now)
  const rowOf = async (id: string) => {
    const [row] = await inTenant(() => db.execute<{ starting_run: { runId: string; sent?: object } | null; last_run_at: string | null }>(sql`SELECT starting_run, last_run_at FROM task_definitions WHERE id = ${id}::uuid`))
    return row!
  }
  const runsOf = (id: string) =>
    inTenant(async () => Array.from(await db.execute<{ id: string; status: string; backend_job_id: string | null; prompt: string }>(sql`SELECT id, status, backend_job_id, plan ->> 'prompt' AS prompt FROM task_runs WHERE definition_id = ${id}::uuid ORDER BY created_at`)))

  async function workerEndsWhileStarting(id: string, when: NonNullable<typeof host.workerEnds>): Promise<void> {
    host.workerEnds = when
    void fire(id)
    await vi.waitFor(async () => {
      expect((await rowOf(id)).starting_run?.sent).toBeDefined()
      if (when === 'after the host took it') expect(host.jobs.size).toBe(1)
    }, { timeout: 5_000 })
    host.workerEnds = null
  }

  async function repair(now: Date): Promise<Awaited<ReturnType<typeof scheduling.fireTaskDefinition>>[]> {
    engine.repairs.length = 0
    await withPlatformAccess('test repair', () => scheduling.repairSchedules(now))
    return Promise.all(engine.repairs.map((input) => scheduling.fireTaskDefinition(input, now)))
  }

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    ;({ withTenant, withPlatformAccess } = await import('@/lib/db/tenant-context'))
    db = (await import('@/lib/db')).getDb()
    scheduling = await import('./fire-definition')
    const [row] = await inTenant(() =>
      db.execute<{ id: string }>(sql`
        INSERT INTO projects (organization_id, name, created_by, collection_name)
        VALUES (${ORG}, 'Seestadt D12', 'user_1', ${`proj_cut_short_${STAMP}`}) RETURNING id`),
    )
    projectId = row!.id
  })

  beforeEach(async () => {
    host.jobs.clear()
    host.unreachable = false
    host.breaks = null
    host.workerEnds = null
    engine.repairs.length = 0
    engine.at.length = 0
    await inTenant(() => db.execute(sql`DELETE FROM task_definitions WHERE organization_id = ${ORG}`))
  })

  afterAll(async () => {
    if (!url) return
    await withPlatformAccess('test teardown', async () => {
      for (const table of ['task_runs', 'task_definitions', 'conversations', 'projects']) {
        await db.execute(sql`DELETE FROM ${sql.identifier(table)} WHERE organization_id = ${ORG}`)
      }
    })
    const { closeDb } = await import('@/lib/db')
    await closeDb()
  })

  it('leaves nothing behind when the worker lives', async () => {
    const id = await automation()
    expect(await fire(id)).toMatchObject({ fired: true })

    const [run] = await runsOf(id)
    expect(run).toMatchObject({ status: 'running', backend_job_id: run!.id })
    expect(await rowOf(id)).toMatchObject({ starting_run: null, last_run_at: expect.anything() })
    expect(await repair(inMinutes(60))).toEqual([])
    expect(host.jobs.size).toBe(1)
  })

  it.each(['schedule', 'once'] as const)('starts a %s run the host never heard of, once', async (trigger) => {
    const id = await automation(trigger)
    await workerEndsWhileStarting(id, 'before the host hears of it')
    expect(await runsOf(id)).toEqual([])

    expect(await repair(inMinutes(11))).toMatchObject([{ fired: true }])
    expect(await repair(inMinutes(22))).toEqual([])

    expect(await runsOf(id)).toMatchObject([{ status: 'running' }])
    expect(host.jobs.size).toBe(1)
    expect((await rowOf(id)).starting_run).toBeNull()
  })

  it.each([false, true])('records a run the host took, as it was sent, and starts no second one (paused since: %s)', async (paused) => {
    const id = await automation()
    await workerEndsWhileStarting(id, 'after the host took it')
    const [[jobId, prompt]] = [...host.jobs]
    if (paused) await inTenant(() => db.execute(sql`UPDATE task_definitions SET enabled = false WHERE id = ${id}::uuid`))

    expect(await repair(inMinutes(11))).toMatchObject([{ fired: true, jobId }])

    expect(await runsOf(id)).toEqual([{ id: jobId, status: 'running', backend_job_id: jobId, prompt }])
    expect(host.jobs.size).toBe(1)
  })

  it.each(['before it took the job', 'after it took the job'] as const)('asks again a minute later when the host breaks off %s, and one run comes of it', async (moment) => {
    const id = await automation()
    host.breaks = moment
    expect(await fire(id)).toEqual({ fired: false, reason: 'postponed' })
    expect(await runsOf(id)).toEqual([])
    expect(engine.at).toEqual([inMinutes(1)])

    host.breaks = null
    expect(await scheduling.fireTaskDefinition(engine.repairs[0]!, inMinutes(1))).toMatchObject({ fired: true })
    expect(await runsOf(id)).toMatchObject([{ status: 'running' }])
    expect(host.jobs.size).toBe(1)
  })

  it('gives up on a host that breaks off every time, before the repair would step in, and says so', async () => {
    const id = await automation()
    host.breaks = 'before it took the job'
    await fire(id)
    for (const at of engine.at) await scheduling.fireTaskDefinition(engine.repairs[engine.at.indexOf(at)]!, at)

    expect(engine.at).toEqual([inMinutes(1), inMinutes(5)])
    expect(Math.max(...scheduling.WAITS_BEFORE_ASKING)).toBeLessThan(scheduling.START_CUT_SHORT_AFTER_MINUTES * 60_000)
    expect(await runsOf(id)).toMatchObject([{ status: 'error' }])
    expect((await rowOf(id)).starting_run).toBeNull()
  })

  it('does not start what somebody paused before the host heard of it', async () => {
    const id = await automation()
    await workerEndsWhileStarting(id, 'before the host hears of it')
    await inTenant(() => db.execute(sql`UPDATE task_definitions SET enabled = false WHERE id = ${id}::uuid`))

    expect(await repair(inMinutes(11))).toEqual([{ fired: false, reason: 'disabled' }])
    expect(host.jobs.size).toBe(0)
    expect((await rowOf(id)).starting_run).toBeNull()
  })

  it('leaves a start alone while its worker may still be at it', async () => {
    const id = await automation()
    await workerEndsWhileStarting(id, 'before the host hears of it')
    expect(await repair(inMinutes(5))).toEqual([])
  })

  it('waits for a host that does not answer instead of guessing', async () => {
    const id = await automation()
    await workerEndsWhileStarting(id, 'after the host took it')
    host.unreachable = true
    await expect(repair(inMinutes(11))).rejects.toThrow('agent host away')
    expect(await runsOf(id)).toEqual([])

    host.unreachable = false
    expect(await repair(inMinutes(22))).toMatchObject([{ fired: true }])
    expect(host.jobs.size).toBe(1)
  })

  it('gives one start to one of several repairs, and none to a repair overtaken by a later one', async () => {
    const id = await automation()
    await workerEndsWhileStarting(id, 'before the host hears of it')
    const claim = async (minutes: number) => {
      engine.repairs.length = 0
      await withPlatformAccess('test repair', () => scheduling.repairSchedules(inMinutes(minutes)))
      return engine.repairs[0]!
    }
    const overtaken = await claim(11)
    const latest = await claim(22)

    const outcomes = await Promise.all([overtaken, latest, latest].map((input) => scheduling.fireTaskDefinition(input, inMinutes(23))))
    expect(outcomes.filter((outcome) => outcome.fired)).toHaveLength(1)
    expect(host.jobs.size).toBe(1)
    expect(await runsOf(id)).toHaveLength(1)
  })

  it('settles the start before it takes the next turn, which stays due', async () => {
    const id = await automation()
    await workerEndsWhileStarting(id, 'before the host hears of it')
    const next = new Date('2026-01-12T08:00:00.000Z')
    expect(await fire(id, next, next)).toEqual({ fired: false, reason: 'not-due' })

    await repair(next)
    await inTenant(() => db.execute(sql`UPDATE task_runs SET status = 'succeeded' WHERE definition_id = ${id}::uuid`))
    expect(await fire(id, next, next)).toMatchObject({ fired: true })
    expect(await runsOf(id)).toHaveLength(2)
  })

  it('keeps one run when the worker thought dead comes back', async () => {
    const id = await automation()
    await workerEndsWhileStarting(id, 'after the host took it')
    const { starting_run } = await rowOf(id)
    await repair(inMinutes(11))

    const { fireScheduledJob } = await import('@/lib/jobs/service')
    const { findDefinition } = await import('@/lib/tasks/repository')
    await inTenant(async () => {
      const definition = (await findDefinition(id, ORG))!
      await fireScheduledJob({ ...definition, trigger: 'once' }, { startingRunId: starting_run!.runId })
    })
    expect(await runsOf(id)).toHaveLength(1)
    expect(host.jobs.size).toBe(1)
  })
})
