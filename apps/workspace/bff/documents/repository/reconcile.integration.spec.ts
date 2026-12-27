/**
 * @vitest-environment node
 *
 * A state the file service tells is written once per revision, against a REAL
 * Postgres through the restricted runtime role:
 *
 *   scripts/rls-test-db.sh --only bff/documents/repository/reconcile.integration.spec.ts
 */

import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/jobs-queue/orchestrator', () => ({ triggerBffJob: vi.fn().mockResolvedValue(undefined) }))
import type { FilesDocument } from '@/lib/files-contract/types.generated'
import { FILE_ID, filesDocument, held, searchable } from '@/lib/files/files-document.fixtures'

const url = process.env.TEST_DATABASE_URL
const STAMP = Date.now()
const ORG = `org_files_state_${STAMP}`
const OTHER_ORG = `${ORG}_other`
const USER = `user_files_state_${STAMP}`
const JUDGED = `sha256:${'cd'.repeat(32)}`

describe('the file state suite is not silently skipped in CI', () => {
  it('has a database to run against', () => {
    if (!process.env.RLS_SUITE_REQUIRED) return
    expect(url, 'TEST_DATABASE_URL is unset while RLS_SUITE_REQUIRED is set').toBeTruthy()
  })
})

describe.skipIf(!url)('applyFilesState against Postgres', () => {
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let applyFilesState: typeof import('./reconcile').applyFilesState
  let rememberReading: typeof import('./reconcile').rememberReading
  let changeOf: typeof import('@/lib/files/state-mapping').changeOf
  let readingSettled: typeof import('@/lib/files/reading-settled-queue')

  const inTenant = <T>(organizationId: string, run: () => Promise<T>): Promise<T> =>
    withTenant({ organizationId, userId: USER }, run)

  async function insertDocument(filename: string, status: string): Promise<string> {
    const metadata = JSON.stringify({ filesFile: FILE_ID, filesRound: 0, ingestContentHash: JUDGED })
    const rows = await inTenant(ORG, () =>
      db.execute<{ id: string }>(sql`
        INSERT INTO documents
          (organization_id, created_by, filename, file_id, collection_name, status, scope, content_hash, metadata)
        VALUES
          (${ORG}, ${USER}, ${filename}, ${FILE_ID}::uuid, 'coll_files_state', ${status}, 'office_shelf', ${JUDGED}, ${metadata}::jsonb)
        RETURNING id
      `)
    )
    return String(Array.from(rows)[0]?.id)
  }

  async function stateOf(id: string): Promise<{ status: string; files_revision: number; screened_hash: string | null }> {
    const rows = await inTenant(ORG, () =>
      db.execute<{ status: string; files_revision: number; screened_hash: string | null }>(
        sql`SELECT status, files_revision::int AS files_revision, screened_hash FROM documents WHERE id = ${id}::uuid`
      )
    )
    const row = Array.from(rows)[0]
    if (!row) throw new Error(`document ${id} is gone`)
    return row
  }

  async function decisionsOf(id: string): Promise<number> {
    const rows = await inTenant(ORG, () =>
      db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM document_quarantine_decisions WHERE document_id = ${id}::uuid`)
    )
    return Number(Array.from(rows)[0]?.n)
  }

  const apply = (organizationId: string, document: FilesDocument) =>
    applyFilesState(organizationId, document.id, document.revision, (row) => changeOf(row, document))

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    withTenant = (await import('@/lib/db/tenant-context')).withTenant
    db = (await import('@/lib/db')).getDb()
    applyFilesState = (await import('./reconcile')).applyFilesState
    rememberReading = (await import('./reconcile')).rememberReading
    changeOf = (await import('@/lib/files/state-mapping')).changeOf
    readingSettled = await import('@/lib/files/reading-settled-queue')
  })

  afterAll(async () => {
    await inTenant(ORG, () => db.execute(sql`DELETE FROM bff_job_queue WHERE lane = ${ORG}`))
    await inTenant(ORG, () => db.execute(sql`DELETE FROM documents WHERE organization_id = ${ORG}`))
  })

  it('writes a newer state once: the same push again changes nothing', async () => {
    const id = await insertDocument('a.pdf', 'pending')

    const first = await apply(ORG, filesDocument(id, searchable(), { revision: 3 }))
    const again = await apply(ORG, filesDocument(id, searchable(), { revision: 3 }))

    expect(first?.after.status).toBe('completed')
    expect(again).toBeNull()
    expect(await stateOf(id)).toEqual({ status: 'completed', files_revision: 3, screened_hash: JUDGED })
  })

  it('ignores a push that arrives after a newer one', async () => {
    const id = await insertDocument('b.pdf', 'pending')

    await apply(ORG, filesDocument(id, { state: 'failed', reason: 'encrypted', read_again: false }, { revision: 5 }))
    const late = await apply(ORG, filesDocument(id, { state: 'reading' }, { revision: 4 }))

    expect(late).toBeNull()
    expect(await stateOf(id)).toMatchObject({ status: 'failed', files_revision: 5 })
  })

  it('settles from a declaration answered at the revision it holds a row the web app failed itself, never one it is reading or one cancelled', async () => {
    const declared = (document: FilesDocument) =>
      applyFilesState(ORG, document.id, document.revision, (row) => changeOf(row, document), undefined, 'declared')
    const failed = await insertDocument('failed.ifc', 'pending')
    const extracting = await insertDocument('extracting.ifc', 'pending')
    const cancelled = await insertDocument('cancelled.ifc', 'pending')
    await apply(ORG, filesDocument(failed, searchable(), { revision: 5 }))
    await apply(ORG, filesDocument(extracting, searchable(), { revision: 5 }))
    await apply(ORG, filesDocument(cancelled, searchable(), { revision: 5 }))
    await inTenant(ORG, () => db.execute(sql`UPDATE documents SET status = 'failed', error_message = 'extraction_failed' WHERE id = ${failed}::uuid`))
    await inTenant(ORG, () => db.execute(sql`UPDATE documents SET status = 'processing' WHERE id = ${extracting}::uuid`))
    await inTenant(ORG, () => db.execute(sql`UPDATE documents SET status = 'cancelled' WHERE id = ${cancelled}::uuid`))

    expect(await apply(ORG, filesDocument(failed, searchable(), { revision: 5 }))).toBeNull()
    expect((await declared(filesDocument(failed, searchable(), { revision: 5 })))?.after.status).toBe('completed')
    expect(await declared(filesDocument(failed, searchable(), { revision: 5 }))).toBeNull()
    expect(await declared(filesDocument(extracting, searchable(), { revision: 5 }))).toBeNull()
    expect(await declared(filesDocument(cancelled, searchable(), { revision: 5 }))).toBeNull()

    expect(await stateOf(failed)).toMatchObject({ status: 'completed', files_revision: 5 })
    expect(await stateOf(extracting)).toMatchObject({ status: 'processing', files_revision: 5 })
    expect(await stateOf(cancelled)).toMatchObject({ status: 'cancelled', files_revision: 5 })
  })

  it('holds a document with one decision row, however often the hold is told', async () => {
    const id = await insertDocument('c.pdf', 'processing')

    await apply(ORG, filesDocument(id, held(), { revision: 2 }))
    await apply(ORG, filesDocument(id, held(), { revision: 2 }))

    expect(await stateOf(id)).toMatchObject({ status: 'quarantined', files_revision: 2 })
    expect(await decisionsOf(id)).toBe(1)
  })

  it('writes nothing for a push about a file the row no longer names, and keeps its revision', async () => {
    const id = await insertDocument('d.pdf', 'pending')

    const stale = await apply(ORG, filesDocument(id, searchable(), { revision: 6, file: '00000000-0000-4000-8000-000000000099' }))

    expect(stale).toBeNull()
    expect(await stateOf(id)).toMatchObject({ status: 'pending', files_revision: 0 })
  })

  it("does not reach another organization's document", async () => {
    const id = await insertDocument('e.pdf', 'pending')

    expect(await apply(OTHER_ORG, filesDocument(id, searchable(), { revision: 1 }))).toBeNull()
    expect(await stateOf(id)).toMatchObject({ status: 'pending', files_revision: 0 })
  })

  async function queuedFor(id: string): Promise<string[]> {
    const rows = await inTenant(ORG, () =>
      db.execute<{ job_id: string }>(sql`SELECT job_id::text AS job_id FROM bff_job_queue WHERE kind = 'reading_settled' AND payload->>'documentId' = ${id}`)
    )
    return Array.from(rows).map((row) => row.job_id)
  }

  it('queues what follows a settled reading with the row, once per revision, and not at all when the write fails', async () => {
    const id = await insertDocument('f.pdf', 'processing')
    const settle = (document: FilesDocument, then = readingSettled.queueReadingSettled) =>
      applyFilesState(ORG, document.id, document.revision, (row) => changeOf(row, document), (_after, tx) =>
        then(ORG, document.id, document.revision, tx)
      )

    await expect(settle(filesDocument(id, searchable(), { revision: 2 }), async () => {
      throw new Error('the queue refused')
    })).rejects.toThrow('the queue refused')
    expect(await stateOf(id)).toMatchObject({ status: 'processing', files_revision: 0 })

    await settle(filesDocument(id, searchable(), { revision: 3 }))
    await settle(filesDocument(id, searchable(), { revision: 3 }))

    expect(await stateOf(id)).toMatchObject({ status: 'completed', files_revision: 3 })
    expect(await queuedFor(id)).toEqual([readingSettled.readingSettledJobId(id, 3)])
  })

  it('queues the reading again when the job of that revision died, so a row settled again at its revision is projected', async () => {
    const id = await insertDocument('h.pdf', 'processing')
    const jobId = readingSettled.readingSettledJobId(id, 6)
    await inTenant(ORG, () => readingSettled.queueReadingSettled(ORG, id, 6, db))
    await inTenant(ORG, () => db.execute(sql`UPDATE bff_job_queue SET status = 'dead', dead_at = now() WHERE job_id = ${jobId}::uuid`))

    expect(await inTenant(ORG, () => readingSettled.queueReadingSettled(ORG, id, 6, db))).toBe(true)
    expect(await inTenant(ORG, () => readingSettled.queueReadingSettled(ORG, id, 6, db))).toBe(false)

    const rows = await inTenant(ORG, () => db.execute<{ status: string }>(sql`SELECT status FROM bff_job_queue WHERE job_id = ${jobId}::uuid`))
    expect(Array.from(rows)).toEqual([{ status: 'queued' }])
  })

  it('keeps a reading only on a completed row still at the revision it was told for', async () => {
    const id = await insertDocument('g.pdf', 'pending')
    await apply(ORG, filesDocument(id, searchable(), { revision: 4 }))

    expect(await rememberReading(ORG, id, 3, { summary: 'older' })).toBe(false)
    expect(await rememberReading(OTHER_ORG, id, 4, { summary: 'elsewhere' })).toBe(false)
    expect(await rememberReading(ORG, id, 4, { summary: 'Einreichplan' })).toBe(true)

    const rows = await inTenant(ORG, () => db.execute<{ reading: unknown; file: unknown }>(sql`SELECT metadata->'filesReading' AS reading, metadata->'filesFile' AS file FROM documents WHERE id = ${id}::uuid`))
    expect(Array.from(rows)[0]).toEqual({ reading: { summary: 'Einreichplan' }, file: FILE_ID })
  })
})
