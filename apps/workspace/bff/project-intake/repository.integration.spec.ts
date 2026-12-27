/**
 * @vitest-environment node
 *
 * Project intakes (migration 0144) against a REAL Postgres through the
 * restricted runtime role:
 *
 *   bash scripts/rls-test-db.sh --only bff/project-intake/repository.integration.spec.ts
 *
 * What it proves, each a claim about SQL a mocked handle cannot disagree with:
 *   - an intake is born `waiting` with empty lists, in its creator's transaction;
 *   - a reading is single-flight: a second claim while one runs finds nothing,
 *     a rerun is recorded instead;
 *   - a finished setup of a working project reads later files and stays
 *     finished, and a past project's is never read again;
 *   - ending a reading is compare-and-swap on its job: a stale job finds
 *     nothing, the current one ends it with what it read;
 *   - dismissed values append, from two writers alike;
 *   - the proposed buildings are replaced only over the list stored, read raw;
 *   - the outcome lookup finds the intake by its job, in its organization only;
 *   - the open-setup lookup leaves out a finished one, whatever it reads;
 *   - the database refuses a reading without a job and a completion without
 *     who finished it, and another organization neither reads an intake nor
 *     plants one on this organization's project.
 *
 * `task db:test:rls` (scripts/rls-test-db.sh) runs it with the other suites.
 */

import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'


const url = process.env.TEST_DATABASE_URL
const STAMP = Date.now()
const ORG = `org_intake_${STAMP}`
const OTHER_ORG = `${ORG}_other`
const USER = `user_intake_${STAMP}`
const DOC = '0b7c8f5e-1d1e-4c39-9d2c-3f0f6c1a2b3c'

describe('the project-intakes suite is not silently skipped in CI', () => {
  it('has a database to run against', () => {
    if (!process.env.RLS_SUITE_REQUIRED) return
    expect(url, 'TEST_DATABASE_URL is unset while RLS_SUITE_REQUIRED is set').toBeTruthy()
  })
})

describe.skipIf(!url)('project intakes against live Postgres', () => {
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let withPlatformAccess: typeof import('@/lib/db/tenant-context').withPlatformAccess
  let repo: typeof import('./repository')
  const ids = { project: '', second: '', otherProject: '' }

  const inOrg = <T>(organizationId: string, run: () => PromiseLike<T>) =>
    withTenant({ organizationId, userId: USER }, run)

  async function project(organizationId: string, name: string): Promise<string> {
    const rows = await inOrg(organizationId, () =>
      db.execute<{ id: string }>(sql`
        insert into projects (organization_id, name, created_by, collection_name)
        values (${organizationId}, ${name}, ${USER}, ${`proj_intake_${name}_${STAMP}`}) returning id`)
    )
    return String(Array.from(rows)[0]?.id)
  }

  const insert = (organizationId: string, projectId: string) =>
    inOrg(organizationId, () =>
      db.transaction((tx) =>
        repo.insertProjectIntake(tx, { organizationId, projectId, createdBy: USER, mode: 'active', status: 'waiting' })
      )
    )

  const claim = (jobId: string, projectId = ids.project) =>
    repo.claimIntakeReading(ORG, projectId, { jobId, requestedBy: USER, forgetRead: false, now: new Date() })

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    const context = await import('@/lib/db/tenant-context')
    withTenant = context.withTenant
    withPlatformAccess = context.withPlatformAccess
    db = (await import('@/lib/db')).getDb()
    repo = await import('./repository')
    ids.project = await project(ORG, 'Wohnbau')
    ids.second = await project(ORG, 'Zubau')
    ids.otherProject = await project(OTHER_ORG, 'Fremd')
  })

  afterAll(async () => {
    if (!db) return
    await withPlatformAccess('test teardown', async () => {
      for (const organizationId of [ORG, OTHER_ORG]) {
        await db.execute(sql`delete from projects where organization_id = ${organizationId}`)
      }
    })
    const { closeDb } = await import('@/lib/db')
    await closeDb()
  })

  it('is born waiting, with empty lists, and reads back by its project', async () => {
    const row = await insert(ORG, ids.project)
    expect(row).toMatchObject({ status: 'waiting', jobId: null, documentsRead: [], dismissed: [], rerunRequested: false })
    expect((await repo.findProjectIntake(ORG, ids.project))?.id).toBe(row.id)
    await insert(ORG, ids.second)
  })

  it('reads a single flight: a second claim finds nothing while one runs, and a rerun is recorded instead', async () => {
    const first = await claim(`job-a-${STAMP}`)
    expect(first).toMatchObject({ status: 'reading', jobId: `job-a-${STAMP}`, requestedBy: USER })
    expect(first?.startedAt).toBeInstanceOf(Date)

    expect(await claim(`job-b-${STAMP}`)).toBeNull()
    expect((await repo.requestIntakeRerun(ORG, ids.project))?.rerunRequested).toBe(true)
    expect((await repo.findProjectIntakeByJobId(ORG, `job-a-${STAMP}`))?.projectId).toBe(ids.project)
    expect(await repo.findProjectIntakeByJobId(OTHER_ORG, `job-a-${STAMP}`)).toBeNull()
  })

  it('keeps the running reading’s opened files for its own job only', async () => {
    expect(await repo.setIntakeReadingFiles(ORG, ids.project, `job-stale-${STAMP}`, ['a.pdf'])).toBeNull()
    expect(await repo.setIntakeReadingFiles(OTHER_ORG, ids.project, `job-a-${STAMP}`, ['a.pdf'])).toBeNull()
    const stored = await repo.setIntakeReadingFiles(ORG, ids.project, `job-a-${STAMP}`, ['Einreichplan.pdf', 'Schnitt.pdf'])
    expect(stored?.readingFiles).toEqual(['Einreichplan.pdf', 'Schnitt.pdf'])
  })

  it('ends a reading only for its own job, with what it read', async () => {
    const now = new Date()
    expect(await repo.endIntakeReading(ORG, ids.project, `job-stale-${STAMP}`, { status: 'ready', now })).toBeNull()

    const ended = await repo.endIntakeReading(ORG, ids.project, `job-a-${STAMP}`, {
      status: 'ready',
      now,
      documentsRead: [{ documentId: DOC, contentHash: 'sha256:abc' }],
      counts: { documentsRead: 1, suggested: 4, contradictions: 1, decisiveOpen: 2 },
      summary: 'Zwei Pläne gelesen.',
      traceId: 'trace-1',
    })
    expect(ended).toMatchObject({
      status: 'ready',
      documentsRead: [{ documentId: DOC, contentHash: 'sha256:abc' }],
      counts: { decisiveOpen: 2 },
      summary: 'Zwei Pläne gelesen.',
      traceId: 'trace-1',
    })
    expect(await repo.endIntakeReading(ORG, ids.project, `job-a-${STAMP}`, { status: 'failed', now })).toBeNull()

    const forgetting = await repo.claimIntakeReading(ORG, ids.project, {
      jobId: `job-c-${STAMP}`,
      requestedBy: USER,
      forgetRead: true,
      now,
    })
    expect(forgetting).toMatchObject({ status: 'reading', documentsRead: [], readingFiles: [], rerunRequested: false })
    await repo.endIntakeReading(ORG, ids.project, `job-c-${STAMP}`, { status: 'failed', now })
  })

  it('appends dismissed values, from two writers alike', async () => {
    await Promise.all([
      repo.addIntakeDismissed(ORG, ids.project, [{ key: 'building_type@bldg1', value: 'small' }]),
      repo.addIntakeDismissed(ORG, ids.project, [{ key: 'storeys_above_ground@bldg1', value: 4 }]),
    ])
    const row = await repo.findProjectIntake(ORG, ids.project)
    expect(row?.dismissed).toEqual(
      expect.arrayContaining([
        { key: 'building_type@bldg1', value: 'small' },
        { key: 'storeys_above_ground@bldg1', value: 4 },
      ])
    )
  })

  it('replaces the proposed buildings only over the list it read, dismissing a name with it', async () => {
    const proposal = {
      id: 'proposal-0b7c8f5e-1d1e-4c39-9d2c-3f0f6c1a2b3c',
      name: 'Haus B – Hofhaus',
      evidence: { kind: 'document' as const, fileName: 'Baubeschreibung.pdf', page: 1, quote: 'Haus B – Hofhaus' },
      readingId: `job-p-${STAMP}`,
      values: [],
    }
    const proposed = await repo.replaceIntakeProposals(ORG, ids.project, { expected: [], next: [proposal] })
    expect(proposed?.proposedBuildings).toEqual([proposal])
    expect(await repo.replaceIntakeProposals(ORG, ids.project, { expected: [], next: [] })).toBeNull()

    const dismissed = await repo.replaceIntakeProposals(ORG, ids.project, {
      expected: [proposal],
      next: [],
      dismissed: [{ key: 'building_proposal', value: 'Haus B – Hofhaus' }],
    })
    expect(dismissed?.proposedBuildings).toEqual([])
    expect(dismissed?.dismissed).toEqual(expect.arrayContaining([{ key: 'building_proposal', value: 'Haus B – Hofhaus' }]))
  })

  it('replaces the proposed buildings over what is stored, even an entry this build cannot read', async () => {
    const unreadable = [{ id: 'proposal-written-by-a-newer-build', name: '' }]
    await inOrg(ORG, () =>
      db.execute(
        sql`update project_intakes set proposed_buildings = ${JSON.stringify(unreadable)}::jsonb where project_id = ${ids.project}::uuid`
      )
    )
    const found = await repo.findIntakeProposals(ORG, ids.project)
    expect(found?.row.proposedBuildings).toEqual([])
    expect(found?.stored).toEqual(unreadable)

    const replaced = await repo.replaceIntakeProposals(ORG, ids.project, { expected: found?.stored, next: [] })
    expect(replaced?.proposedBuildings).toEqual([])
  })

  const openIds = async (organizationId: string, projectIds: string[]) =>
    (await repo.listOpenIntakes(organizationId, projectIds)).map((intake) => intake.projectId)

  it('finishes the setup once, and reads later files into a finished one without opening it again', async () => {
    expect(await openIds(ORG, [ids.project, ids.second, ids.otherProject])).toEqual(expect.arrayContaining([ids.project, ids.second]))
    const done = await repo.completeProjectIntake(ORG, ids.second, USER, new Date())
    expect(done).toMatchObject({ status: 'completed', completedBy: USER })
    expect(done?.completedAt).toBeInstanceOf(Date)
    expect(await repo.completeProjectIntake(ORG, ids.second, USER, new Date())).toBeNull()

    expect(await repo.listProjectIdsTakingFiles(ORG, [ids.second, ids.otherProject])).toEqual([ids.second])
    const reading = await claim(`job-d-${STAMP}`, ids.second)
    expect(reading).toMatchObject({ status: 'completed', jobId: `job-d-${STAMP}`, finishedAt: null, completedBy: USER })
    expect(await claim(`job-e-${STAMP}`, ids.second)).toBeNull()
    expect((await repo.requestIntakeRerun(ORG, ids.second))?.rerunRequested).toBe(true)
    expect(await openIds(ORG, [ids.project, ids.second])).toEqual([ids.project])

    const documentsRead = [{ documentId: DOC, contentHash: 'sha256:later' }]
    const ended = await repo.endIntakeReading(ORG, ids.second, `job-d-${STAMP}`, { status: 'ready', now: new Date(), documentsRead })
    expect(ended).toMatchObject({ status: 'completed', documentsRead, completedBy: USER })
    expect(ended?.finishedAt).toBeInstanceOf(Date)

    expect(await claim(`job-f-${STAMP}`, ids.second)).toMatchObject({ status: 'completed', rerunRequested: false })
    expect(await repo.endIntakeReading(ORG, ids.second, `job-f-${STAMP}`, { status: 'failed', now: new Date() })).toMatchObject({
      status: 'completed',
      documentsRead,
    })
    expect(await openIds(ORG, [ids.second])).toEqual([])
  })

  it('reads nothing more into a past project once it is finished', async () => {
    const past = await project(ORG, 'Altbau')
    await inOrg(ORG, () =>
      db.transaction((tx) =>
        repo.insertProjectIntake(tx, {
          organizationId: ORG,
          projectId: past,
          createdBy: USER,
          mode: 'closing',
          closing: { outcome: 'completed', endedOn: '2024-06' },
          status: 'waiting',
        })
      )
    )
    await repo.completeProjectIntake(ORG, past, USER, new Date())
    expect(await repo.listProjectIdsTakingFiles(ORG, [past])).toEqual([])
    expect(await claim(`job-g-${STAMP}`, past)).toBeNull()
  })

  async function refusal(run: () => Promise<unknown>): Promise<string> {
    try {
      await run()
    } catch (error) {
      const cause = (error as { cause?: unknown }).cause
      return cause instanceof Error ? cause.message : String(error)
    }
    throw new Error('the statement was not refused')
  }

  it('refuses a reading without a job and a completion without who finished it', async () => {
    expect(
      await refusal(() =>
        inOrg(ORG, () =>
          db.execute(sql`update project_intakes set status = 'reading', job_id = null where project_id = ${ids.project}::uuid`)
        )
      )
    ).toMatch(/project_intakes_job_when_reading/)
    expect(
      await refusal(() =>
        inOrg(ORG, () =>
          db.execute(sql`update project_intakes set status = 'completed', completed_at = now() where project_id = ${ids.project}::uuid`)
        )
      )
    ).toMatch(/project_intakes_completion_complete/)
  })

  it('shows another organization nothing, and lets it plant nothing on this organization’s project', async () => {
    expect(await repo.findProjectIntake(OTHER_ORG, ids.project)).toBeNull()
    expect(await openIds(OTHER_ORG, [ids.project])).toEqual([])
    expect(await repo.listProjectIdsTakingFiles(OTHER_ORG, [ids.project])).toEqual([])
    await expect(insert(OTHER_ORG, ids.project)).rejects.toThrow()
  })
})
