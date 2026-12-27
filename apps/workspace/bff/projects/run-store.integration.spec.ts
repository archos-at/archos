/**
 * @vitest-environment node
 */

import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const url = process.env.TEST_DATABASE_URL
const STAMP = `${Date.now()}_${process.pid}`
const ORG = `org_runs_${STAMP}`
const OTHER_ORG = `org_runs_other_${STAMP}`
const PERSON = `user_runs_${STAMP}`

describe.skipIf(!url)('the runs over many documents against Postgres', () => {
  let runs: typeof import('./document-move-runs/repository')
  let withPlatformAccess: typeof import('@/lib/db/tenant-context').withPlatformAccess
  let db: ReturnType<typeof import('@/lib/db').getDb>

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    withPlatformAccess = (await import('@/lib/db/tenant-context')).withPlatformAccess
    db = (await import('@/lib/db')).getDb()
    runs = await import('./document-move-runs/repository')
    for (const org of [ORG, OTHER_ORG]) {
      await withPlatformAccess('test seed: organization', () =>
        db.execute(sql`INSERT INTO organizations (workos_organization_id, display_name) VALUES (${org}, ${org}) ON CONFLICT DO NOTHING`)
      )
    }
  })

  afterAll(async () => {
    if (!db) return
    await withPlatformAccess('test: clean up', async () => {
      await db.execute(sql`DELETE FROM document_move_runs WHERE organization_id = ${ORG}`)
      await db.execute(sql`DELETE FROM bff_job_queue WHERE lane = ${ORG}`)
      await db.execute(sql`DELETE FROM organizations WHERE workos_organization_id IN (${ORG}, ${OTHER_ORG})`)
    })
    const { closeDb } = await import('@/lib/db')
    await closeDb()
  })

  const start = (jobId: string | null = null) =>
    runs.insertDocumentMoveRun({ organizationId: ORG, scope: 'office_shelf', requestedBy: PERSON, status: 'moving', jobId })

  const silentFor = (runId: string, minutes: number) =>
    withPlatformAccess('test: age the run', () =>
      db.execute(sql`UPDATE document_move_runs SET updated_at = now() - make_interval(mins => ${minutes}) WHERE id = ${runId}::uuid`)
    )

  it('writes a slice only from the status and the cursor it was read at', async () => {
    const { id } = await start()
    const slice = { cursor: 1, moved: [{ kind: 'document' as const, id: randomUUID(), from: null }] }
    expect(await runs.updateDocumentMoveRun(ORG, id, ['moving'], slice, { cursor: 0 })).toMatchObject({ id, ...slice })
    expect(await runs.updateDocumentMoveRun(ORG, id, ['moving'], { cursor: 2 }, { cursor: 0 })).toBeNull()
    expect(await runs.updateDocumentMoveRun(ORG, id, ['returning'], { cursor: 2 })).toBeNull()
    expect(await runs.findDocumentMoveRun(ORG, id)).toMatchObject({ status: 'moving', ...slice })
  })

  it('knows no run of another organization', async () => {
    const { id } = await start()
    await silentFor(id, 10)
    expect(await runs.findDocumentMoveRun(OTHER_ORG, id)).toBeNull()
    expect(await runs.updateDocumentMoveRun(OTHER_ORG, id, ['moving'], { cursor: 1 })).toBeNull()
    expect(await runs.failStalledDocumentMoveRun(OTHER_ORG, id)).toBeNull()
  })

  it('fails a run only once it is silent and no job for it waits or works', async () => {
    const jobId = randomUUID()
    const { id } = await start(jobId)
    expect(await runs.failStalledDocumentMoveRun(ORG, id)).toBeNull()
    await silentFor(id, 10)
    await withPlatformAccess('test: queue the job', () =>
      db.execute(sql`INSERT INTO bff_job_queue (job_id, kind, lane) VALUES (${jobId}::uuid, 'move_documents', ${ORG})`)
    )
    expect(await runs.failStalledDocumentMoveRun(ORG, id)).toBeNull()
    await withPlatformAccess('test: the job died', () =>
      db.execute(sql`UPDATE bff_job_queue SET status = 'dead', dead_at = now() WHERE job_id = ${jobId}::uuid`)
    )
    expect(await runs.failStalledDocumentMoveRun(ORG, id)).toMatchObject({ id, status: 'failed', finishedAt: expect.any(Date) })
    expect(await runs.failStalledDocumentMoveRun(ORG, id)).toBeNull()
  })
})
