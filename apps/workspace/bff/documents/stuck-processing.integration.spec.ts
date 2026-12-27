/**
 * @vitest-environment node
 *
 * A model read waits on a job of ours. Against a REAL Postgres, as the restricted runtime role: the sweep ends the read
 * when nobody is coming for that job any more, and leaves it while somebody may still be.
 *
 *   bash scripts/rls-test-db.sh --only bff/documents/stuck-processing.integration.spec.ts
 */
import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/documents/shelf-live', () => ({ publishShelfChanged: () => undefined }))
vi.mock('@/lib/analytics/ingest-events', () => ({ announceIngestFailed: () => undefined }))

const url = process.env.TEST_DATABASE_URL
const STAMP = Date.now()
const ORG = `org_stuck_${STAMP}`
const BUSY_ORG = `org_stuck_busy_${STAMP}`
const USER = `user_stuck_${STAMP}`
const MINUTE = 60_000
const NOW = new Date()
const LONG_AGO = new Date(NOW.getTime() - 40 * MINUTE)

interface Job {
  status: 'queued' | 'claimed' | 'dead'
  attempts?: number
  heartbeatAt?: Date
}

describe.skipIf(!url)('a model read whose job will not come', () => {
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let context: typeof import('@/lib/db/tenant-context')
  let sweep: typeof import('./stuck-processing')

  const projectOf = new Map<string, string>()

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    context = await import('@/lib/db/tenant-context')
    db = (await import('@/lib/db')).getDb()
    sweep = await import('./stuck-processing')
    for (const organization of [ORG, BUSY_ORG]) {
      const project = randomUUID()
      projectOf.set(organization, project)
      await context.withPlatformAccess('test seed: organization', () =>
        db.execute(sql`insert into organizations (workos_organization_id, display_name) values (${organization}, ${organization}) on conflict do nothing`)
      )
      await context.withTenant({ organizationId: organization }, () =>
        db.execute(sql`
          insert into projects (id, organization_id, name, created_by, collection_name)
          values (${project}::uuid, ${organization}, 'Modelle', ${USER}, ${'proj_' + project})
        `)
      )
    }
  }, 60_000)

  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterAll(async () => {
    if (!db) return
    for (const organization of [ORG, BUSY_ORG]) {
      await context.withPlatformAccess('test teardown', () => db.execute(sql`DELETE FROM bff_job_queue WHERE lane = ${organization}`))
      await context.withTenant({ organizationId: organization }, async () => {
        await db.execute(sql`DELETE FROM documents WHERE organization_id = ${organization}`)
        await db.execute(sql`DELETE FROM projects WHERE organization_id = ${organization}`)
      })
      await context.withPlatformAccess('test teardown', () => db.execute(sql`DELETE FROM organizations WHERE workos_organization_id = ${organization}`))
    }
    const { closeDb } = await import('@/lib/db')
    await closeDb()
  })

  const job = async (organization: string, { status, attempts = 0, heartbeatAt }: Job): Promise<string> => {
    const jobId = randomUUID()
    const claim = status === 'claimed' ? { by: 'w-1', at: heartbeatAt ?? NOW } : null
    await context.withTenant({ organizationId: organization }, () =>
      db.execute(sql`
        insert into bff_job_queue (job_id, kind, lane, status, attempts, claimed_by, claimed_at, heartbeat_at, dead_at)
        values (${jobId}::uuid, 'bim_extract', ${organization}, ${status}, ${attempts}, ${claim?.by ?? null},
                ${claim ? claim.at.toISOString() : null}::timestamptz, ${claim ? claim.at.toISOString() : null}::timestamptz,
                ${status === 'dead' ? NOW.toISOString() : null}::timestamptz)
      `)
    )
    return jobId
  }

  const readingSince = async (organization: string, since: Date, jobId: string): Promise<string> => {
    const rows = await context.withTenant({ organizationId: organization }, () =>
      db.execute<{ id: string }>(sql`
        insert into documents (organization_id, created_by, filename, file_id, collection_name, status, scope, project_id, metadata, updated_at)
        values (${organization}, ${USER}, ${`Haus ${randomUUID()}.ifc`}, gen_random_uuid(), 'coll_stuck', 'processing', 'project',
                ${projectOf.get(organization)}::uuid, ${JSON.stringify({ bffJobId: jobId })}::jsonb, ${since.toISOString()}::timestamptz)
        returning id
      `)
    )
    return String(Array.from(rows)[0].id)
  }

  const stateOf = async (organization: string, id: string) => {
    const rows = await context.withTenant({ organizationId: organization }, () =>
      db.execute<{ status: string; error_message: string | null; ingest_retryable: boolean | null }>(
        sql`select status, error_message, ingest_retryable from documents where id = ${id}::uuid`
      )
    )
    return Array.from(rows)[0]
  }

  it('ends a read whose job never started while nothing of its office ran, and says it may be read again', async () => {
    const id = await readingSince(ORG, LONG_AGO, await job(ORG, { status: 'queued' }))

    await sweep.recoverStuckProcessing(NOW)

    expect(await stateOf(ORG, id)).toEqual({ status: 'failed', error_message: 'dispatch_failed', ingest_retryable: true })
  })

  it('leaves a read whose job waits behind work its office is doing right now', async () => {
    await job(BUSY_ORG, { status: 'claimed', heartbeatAt: new Date(NOW.getTime() - MINUTE) })
    const id = await readingSince(BUSY_ORG, LONG_AGO, await job(BUSY_ORG, { status: 'queued' }))

    await sweep.recoverStuckProcessing(NOW)

    expect((await stateOf(BUSY_ORG, id)).status).toBe('processing')
  })

  it('leaves a read that began only a moment ago', async () => {
    const id = await readingSince(ORG, new Date(NOW.getTime() - MINUTE), await job(ORG, { status: 'queued' }))

    await sweep.recoverStuckProcessing(NOW)

    expect((await stateOf(ORG, id)).status).toBe('processing')
  })

  it('leaves a read whose job is between two attempts: it ends dead, and then the read with it', async () => {
    const id = await readingSince(ORG, LONG_AGO, await job(ORG, { status: 'queued', attempts: 1 }))

    await sweep.recoverStuckProcessing(NOW)

    expect((await stateOf(ORG, id)).status).toBe('processing')
  })

  it('still ends a read whose job died or is gone, as before', async () => {
    const dead = await readingSince(ORG, LONG_AGO, await job(ORG, { status: 'dead', attempts: 3 }))
    const gone = await readingSince(ORG, LONG_AGO, randomUUID())

    await sweep.recoverStuckProcessing(NOW)

    expect((await stateOf(ORG, dead)).error_message).toBe('extraction_failed')
    expect((await stateOf(ORG, gone)).error_message).toBe('extraction_failed')
  })
})
