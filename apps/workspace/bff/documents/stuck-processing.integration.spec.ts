/**
 * @vitest-environment node
 *
 * The SQL behind the background-work sweeps (ADR-0079), against a REAL Postgres
 * through the restricted runtime role:
 *
 *   - which documents at `processing` the sweep is handed: those with no job,
 *     and those whose job is dead, and NOT those whose job is still waiting or
 *     running, however many there are, nor those in a folder in the
 *     Papierkorb (ADR-0088);
 *   - that the job id a row remembers leaves with the status;
 *   - which report filings are still `queued` after the window (migration 0105,
 *     its CHECK and its partial index).
 *
 *   TEST_DATABASE_URL=postgres://app_rw@host:port/app \
 *     npx vitest run bff/documents/stuck-processing.integration.spec.ts
 *
 * `task db:test:rls` (scripts/rls-test-db.sh) builds that database and runs it.
 */

import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { internalRead } from '@/lib/documents/document-reader'
import { emptySkillSnapshot } from '@/lib/jobs/types'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/jobs-queue/handlers', async () => ({ JOB_HANDLERS: (await import('@/test-utils/scripted-job-handlers')).SCRIPTED_HANDLERS }))

const url = process.env.TEST_DATABASE_URL
const STAMP = Date.now()
const ORG = `org_stuck_${STAMP}`
const OTHER_ORG = `org_stuck_other_${STAMP}`
const USER = `user_stuck_${STAMP}`
const PROJECT = '0d0d0d0d-0000-4000-8000-000000000001'
const OTHER_PROJECT = '0d0d0d0d-0000-4000-8000-000000000002'

const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000)

describe.skipIf(!url)('background-work sweeps against live Postgres', () => {
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let context: typeof import('@/lib/db/tenant-context')
  let documents: typeof import('./repository')
  let queue: typeof import('@/lib/jobs-queue/repository')
  let tasks: typeof import('@/lib/tasks/repository')

  const docs: Record<string, string> = {}
  const nameOf = (id: string) => Object.entries(docs).find(([, value]) => value === id)?.[0]

  async function seedJob(organizationId: string, status: 'queued' | 'claimed' | 'dead', lastError?: string) {
    const jobId = await context.withTenant({ organizationId }, () =>
      queue.insertJob({ kind: 'bim_extract', organizationId, priority: 1, payload: { documentId: 'x' } }),
    )
    await context.withPlatformAccess('test seed: put the job in its state', () =>
      db.execute(sql`
        UPDATE bff_job_queue
        SET status = ${status}, last_error = ${lastError ?? null}, dead_at = ${status === 'dead' ? sql`now()` : null},
            claimed_by = ${status === 'claimed' ? 'w-0' : null},
            heartbeat_at = ${status === 'claimed' ? sql`now()` : null}
        WHERE job_id = ${jobId}::uuid
      `),
    )
    return jobId
  }

  async function seedDocument(
    name: string,
    fields: {
      organizationId?: string
      projectId?: string
      status?: string
      ageMinutes: number
      jobId?: string
      folderId?: string
    },
  ) {
    const organizationId = fields.organizationId ?? ORG
    const projectId = fields.projectId ?? PROJECT
    const metadata = fields.jobId ? JSON.stringify({ bffJobId: fields.jobId }) : null
    const rows = await context.withTenant({ organizationId }, () =>
      db.execute<{ id: string }>(sql`
        INSERT INTO documents
          (organization_id, created_by, filename, storage_key, collection_name, status, scope, project_id, folder_id, metadata, updated_at)
        VALUES
          (${organizationId}, ${USER}, ${name + '.ifc'}, ${'k/' + name}, 'coll_stuck', ${fields.status ?? 'processing'},
           'project', ${projectId}::uuid, ${fields.folderId ?? null}::uuid, ${metadata}::jsonb,
           ${minutesAgo(fields.ageMinutes).toISOString()}::timestamptz)
        RETURNING id
      `),
    )
    docs[name] = String(Array.from(rows)[0].id)
  }

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    context = await import('@/lib/db/tenant-context')
    documents = await import('./repository')
    queue = await import('@/lib/jobs-queue/repository')
    tasks = await import('@/lib/tasks/repository')
    db = (await import('@/lib/db')).getDb()

    await context.withPlatformAccess('test seed: organizations', async () => {
      for (const org of [ORG, OTHER_ORG]) {
        await db.execute(
          sql`insert into organizations (workos_organization_id, display_name) values (${org}, ${org}) on conflict do nothing`,
        )
      }
    })
    for (const [org, project] of [
      [ORG, PROJECT],
      [OTHER_ORG, OTHER_PROJECT],
    ] as const) {
      await context.withTenant({ organizationId: org }, () =>
        db.execute(sql`
          insert into projects (id, organization_id, name, created_by, collection_name)
          values (${project}, ${org}, 'Stuck', ${USER}, ${'proj_' + project})
        `),
      )
    }

    const waiting = await seedJob(ORG, 'queued')
    const running = await seedJob(ORG, 'claimed')
    const dead = await seedJob(ORG, 'dead', 'object store down')
    await seedDocument('no-job', { ageMinutes: 30 })
    await seedDocument('dead-job', { ageMinutes: 40, jobId: dead })
    await seedDocument('waiting-job', { ageMinutes: 90, jobId: waiting })
    await seedDocument('running-job', { ageMinutes: 90, jobId: running })
    await seedDocument('fresh', { ageMinutes: 2 })
    await seedDocument('finished', { ageMinutes: 60, status: 'completed' })
    const [binned] = Array.from(
      await context.withTenant({ organizationId: ORG }, () =>
        db.execute<{ id: string }>(sql`
          INSERT INTO project_folders (organization_id, project_id, name, path)
          VALUES (${ORG}, ${PROJECT}::uuid, 'Papierkorb', '/Papierkorb')
          RETURNING id
        `),
      ),
    )
    await seedDocument('in-the-bin', { ageMinutes: 50, folderId: String(binned.id) })
    await context.withTenant({ organizationId: ORG }, () =>
      db.execute(sql`
        UPDATE project_folders SET deleted_at = now(), deleted_by = ${USER}, bin_root_id = id
        WHERE id = ${String(binned.id)}::uuid
      `),
    )
    await seedDocument('elsewhere', {
      organizationId: OTHER_ORG,
      projectId: OTHER_PROJECT,
      ageMinutes: 20,
    })
  }, 60_000)

  afterAll(async () => {
    if (!db) return
    await context.withPlatformAccess('test teardown', async () => {
      await db.execute(sql`DELETE FROM task_runs WHERE organization_id IN (${ORG}, ${OTHER_ORG})`)
      await db.execute(sql`DELETE FROM documents WHERE organization_id IN (${ORG}, ${OTHER_ORG})`)
      await db.execute(sql`DELETE FROM bff_job_queue WHERE lane IN (${ORG}, ${OTHER_ORG})`)
      await db.execute(sql`DELETE FROM project_folders WHERE organization_id IN (${ORG}, ${OTHER_ORG})`)
      await db.execute(sql`DELETE FROM projects WHERE organization_id IN (${ORG}, ${OTHER_ORG})`)
    })
    const { closeDb } = await import('@/lib/db')
    await closeDb()
  })

  it('hands the sweep rows with no job or a dead one, across organizations, oldest first', async () => {
    const stuck = await documents.listStuckProcessingDocuments(minutesAgo(15), 100)
    const mine = stuck.filter((row) => nameOf(row.id))

    expect(mine.map((row) => nameOf(row.id))).toEqual(['dead-job', 'no-job', 'elsewhere'])
    expect(mine.find((row) => row.id === docs['dead-job'])).toMatchObject({
      organizationId: ORG,
      jobStatus: 'dead',
      lastError: 'object store down',
    })
    expect(mine.find((row) => row.id === docs['no-job'])).toMatchObject({ jobStatus: null, lastError: null })
    expect(mine.find((row) => row.id === docs.elsewhere)?.organizationId).toBe(OTHER_ORG)
  })

  it('leaves out rows whose job is waiting or running, however old, and rows that are not processing', async () => {
    const stuck = await documents.listStuckProcessingDocuments(minutesAgo(15), 100)
    const names = stuck.map((row) => nameOf(row.id))

    expect(names).not.toContain('waiting-job')
    expect(names).not.toContain('running-job')
    expect(names).not.toContain('fresh')
    expect(names).not.toContain('finished')
  })

  it('leaves out a row in a folder in the Papierkorb: restoring the folder dispatches it again', async () => {
    const stuck = await documents.listStuckProcessingDocuments(minutesAgo(15), 100)

    expect(stuck.map((row) => nameOf(row.id))).not.toContain('in-the-bin')
  })

  it('bounds the batch', async () => {
    const stuck = await documents.listStuckProcessingDocuments(minutesAgo(15), 1)

    expect(stuck).toHaveLength(1)
  })

  it('remembers the job on a row that is processing, and only then', async () => {
    const jobId = await seedJob(ORG, 'queued')
    const read = (name: string) =>
      context.withTenant({ organizationId: ORG }, () => documents.findDocumentInOrg(docs[name], ORG, internalRead('ingest')))

    await context.withTenant({ organizationId: ORG }, () => documents.setDocumentBackgroundJob(docs['no-job'], ORG, jobId))
    await context.withTenant({ organizationId: ORG }, () => documents.setDocumentBackgroundJob(docs.finished, ORG, jobId))

    expect((await read('no-job'))?.metadata).toMatchObject({ bffJobId: jobId })
    expect((await read('finished'))?.metadata ?? {}).not.toHaveProperty('bffJobId')

    const stuck = await documents.listStuckProcessingDocuments(minutesAgo(15), 100)
    expect(stuck.map((row) => row.id)).not.toContain(docs['no-job'])

    await context.withTenant({ organizationId: ORG }, () => documents.markDocumentProcessing(docs['no-job'], ORG))
    expect((await read('no-job'))?.metadata ?? {}).not.toHaveProperty('bffJobId')
  })

  describe('a failure reported by work that no longer owns the row', () => {
    const inOrg = <T,>(work: () => Promise<T>) => context.withTenant({ organizationId: ORG }, work)
    const statusOf = async (name: string) =>
      (await inOrg(() => documents.findDocumentInOrg(docs[name], ORG, internalRead('ingest'))))?.status

    it('does not fail a document that was read to the end after the sweep listed it', async () => {
      const dead = await seedJob(ORG, 'dead', 'converter down')
      await seedDocument('retried-meanwhile', { ageMinutes: 45, jobId: dead })
      const listed = (await documents.listStuckProcessingDocuments(minutesAgo(15), 100)).find(
        (row) => row.id === docs['retried-meanwhile'],
      )
      expect(listed).toMatchObject({ jobStatus: 'dead', jobId: dead })

      await documents.setDocumentIngestJob(docs['retried-meanwhile'], ORG, 'ingest-retry-1')
      await documents.setDocumentReconciledStatus(
        docs['retried-meanwhile'],
        ORG,
        { status: 'completed', errorMessage: null },
        { status: 'pending', jobId: 'ingest-retry-1' },
      )
      expect(await statusOf('retried-meanwhile')).toBe('completed')

      const moved = await inOrg(() =>
        documents.markDocumentIngestFailed(docs['retried-meanwhile'], ORG, 'Ingestion could not be started', {
          backgroundJobId: listed!.jobId,
        }),
      )
      expect(moved).toBe(false)
      expect(await statusOf('retried-meanwhile')).toBe('completed')
    })

    it('does not fail a row a newer round of local work has taken', async () => {
      const dead = await seedJob(ORG, 'dead')
      const next = await seedJob(ORG, 'queued')
      await seedDocument('requeued-meanwhile', { ageMinutes: 45, jobId: dead })
      await inOrg(() => documents.markDocumentProcessing(docs['requeued-meanwhile'], ORG))
      await inOrg(() => documents.setDocumentBackgroundJob(docs['requeued-meanwhile'], ORG, next))

      const moved = await inOrg(() =>
        documents.markDocumentIngestFailed(docs['requeued-meanwhile'], ORG, 'boom', { backgroundJobId: dead }),
      )
      expect(moved).toBe(false)
      expect(await statusOf('requeued-meanwhile')).toBe('processing')
    })

    it('does not fail an archived document when the conversion it was waiting on fails afterwards', async () => {
      await seedDocument('archived-meanwhile', { ageMinutes: 1 })
      await documents.markDocumentNotIndexed(docs['archived-meanwhile'], ORG)

      const moved = await inOrg(() =>
        documents.markDocumentIngestFailed(docs['archived-meanwhile'], ORG, 'boom', { storageKey: 'k/archived-meanwhile' }),
      )
      expect(moved).toBe(false)
      expect(await statusOf('archived-meanwhile')).toBe('stored')
    })

    it('does not fail a row whose bytes were replaced while the job for the old ones ran', async () => {
      await seedDocument('replaced-meanwhile', { ageMinutes: 1 })

      const moved = await inOrg(() =>
        documents.markDocumentIngestFailed(docs['replaced-meanwhile'], ORG, 'boom', { storageKey: 'k/the-old-bytes' }),
      )
      expect(moved).toBe(false)
      expect(await statusOf('replaced-meanwhile')).toBe('processing')
    })

    it('fails the row the work still owns', async () => {
      const dead = await seedJob(ORG, 'dead')
      await seedDocument('still-owned', { ageMinutes: 45, jobId: dead })

      const moved = await inOrg(() =>
        documents.markDocumentIngestFailed(docs['still-owned'], ORG, 'boom', {
          backgroundJobId: dead,
          storageKey: 'k/still-owned',
        }),
      )
      expect(moved).toBe(true)
      expect(await statusOf('still-owned')).toBe('failed')
    })

    it('still fails a document from any state when a new read of it could not be started', async () => {
      await seedDocument('reread-refused', { ageMinutes: 60, status: 'completed' })

      await expect(inOrg(() => documents.markDocumentIngestFailed(docs['reread-refused'], ORG, 'boom'))).resolves.toBe(true)
      expect(await statusOf('reread-refused')).toBe('failed')
    })

    it('keeps an archived document stored when the read that was running reports afterwards', async () => {
      await seedDocument('archived-while-read', { ageMinutes: 1, status: 'uploaded' })
      await documents.setDocumentIngestJob(docs['archived-while-read'], ORG, 'ingest-archived-1')
      await documents.markDocumentNotIndexed(docs['archived-while-read'], ORG)

      const moved = await documents.setDocumentReconciledStatus(
        docs['archived-while-read'],
        ORG,
        { status: 'completed', errorMessage: null },
        { status: 'pending', jobId: 'ingest-archived-1' },
      )
      expect(moved).toBe(false)
      expect(await statusOf('archived-while-read')).toBe('stored')
    })
  })

  it('refuses a filing status the vocabulary does not have', async () => {
    const run = await context.withTenant({ organizationId: ORG }, () =>
      tasks.insertRun({
        organizationId: ORG,
        projectId: PROJECT,
        kind: 'deep-research',
        title: 'a past report',
        plan: { prompt: 'x', skill: emptySkillSnapshot(), dataSources: null, goal: 'x', subject: null },
        requesterUserId: USER,
        trigger: 'delegated',
        status: 'succeeded',
        skillSnapshot: emptySkillSnapshot(),
        backendJobId: `job_filing_check_${STAMP}`,
      }),
    )
    const bad = context.withPlatformAccess('test: a status the CHECK refuses', () =>
      db.execute(sql`UPDATE task_runs SET filing_status = 'someday' WHERE id = ${run.id}`),
    )

    await expect(bad).rejects.toThrow()
  })
  describe('a job that goes dead fails its documents in the same run', () => {
    const ONE_ATTEMPT = { BFF_JOBS_MAX_ATTEMPTS: '1' }
    const inOrg = <T,>(work: () => Promise<T>) => context.withTenant({ organizationId: ORG }, work)
    const rowOf = (name: string) => inOrg(() => documents.findDocumentInOrg(docs[name], ORG, internalRead('ingest')))
    const failingJob = () =>
      inOrg(() => queue.insertJob({ kind: 'office_rendition', organizationId: ORG, priority: 0, payload: { id: 'dies', mode: 'fail-always' } }))
    async function run(jobId: string, env: Record<string, string>) {
      const { runBffJobTask } = await import('@/lib/jobs-queue/task-run')
      const input = { job_id: jobId, kind: 'office_rendition', organization_id: ORG, priority: 'interactive' as const, generation: 0 }
      return runBffJobTask(input, { run: `run-${jobId}`, retryCount: 0, workerId: 'w-1' }, { trigger: async () => undefined }, env)
    }

    it('fails a document it still owns at once, with the reason the sweep writes, and no other', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      vi.spyOn(console, 'warn').mockImplementation(() => {})
      const dying = await failingJob()
      const next = await seedJob(ORG, 'queued')
      await seedDocument('dies-with-job', { ageMinutes: 2, jobId: dying })
      await seedDocument('reread-under-next-job', { ageMinutes: 2, jobId: next })
      await seedDocument('read-meanwhile', { ageMinutes: 2, jobId: dying, status: 'completed' })

      await expect(run(dying, ONE_ATTEMPT)).rejects.toMatchObject({ name: 'PermanentJobError' })

      const { INGEST_DISPATCH_FAILED_MESSAGE } = await import('./ingest-dispatch')
      expect(await rowOf('dies-with-job')).toMatchObject({ status: 'failed', errorMessage: INGEST_DISPATCH_FAILED_MESSAGE })
      expect((await rowOf('reread-under-next-job'))?.status).toBe('processing')
      expect((await rowOf('read-meanwhile'))?.status).toBe('completed')
      expect((await rowOf('no-job'))?.status).not.toBe('failed')
    })

    it('changes nothing while the job has attempts left', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {})
      const retrying = await failingJob()
      await seedDocument('job-retries', { ageMinutes: 2, jobId: retrying })

      await expect(run(retrying, { BFF_JOBS_MAX_ATTEMPTS: '2' })).rejects.toMatchObject({ name: 'RetryLaterError' })

      expect((await rowOf('job-retries'))?.status).toBe('processing')
    })
  })
})
