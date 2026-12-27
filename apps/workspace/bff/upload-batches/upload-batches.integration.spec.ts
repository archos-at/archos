/**
 * @vitest-environment node
 *
 * Upload batches and the quarantine release, against a REAL Postgres
 * (ADR-0086, migrations 0109 and 0110), through the restricted runtime role:
 *
 *   bash scripts/rls-test-db.sh --only bff/upload-batches/upload-batches.integration.spec.ts
 *
 * The unit specs mock the repository; these prove the SQL the claims rest on:
 * a batch completes only once it is sealed and nothing of it is in flight, it
 * completes ONCE however often it is settled (the inbox item it triggers must
 * go out once), another organization cannot see it, and a release takes only
 * for the exact bytes the reviewer saw. And the content gate's decisions
 * (migration 0119): a hold the file service tells is written once per
 * revision, records one decision per hold, and the decision stays owed to the audit
 * trail, outliving its document, until it is marked once; then the retention
 * sweep, and only it, deletes it. And the batch's effects (migration 0195):
 * a person's upload by default, quieter only where a caller said so.
 */

import { sql } from 'drizzle-orm'
import type { Document } from '@/lib/db/schema/documents'
import type { QuarantineCursor } from '@/lib/documents/repository'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { memberReader, REVIEWER_READER, internalRead } from '@/lib/documents/document-reader'
import type { FilesFound } from '@/lib/files-contract/types.generated'
import { FILE_ID, filesDocument, held } from '@/lib/files/files-document.fixtures'


const url = process.env.TEST_DATABASE_URL
const ORG = `org_uploads_${Date.now()}`
const OTHER_ORG = `${ORG}_other`
const USER = 'user_uploads'
const BATCH = '7c1f0f8e-0b6a-4f41-9d3b-5a0b2f9e1a01'

describe.skipIf(!url)('upload batches against Postgres', () => {
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let withPlatformAccess: typeof import('@/lib/db/tenant-context').withPlatformAccess
  let repo: typeof import('./repository')
  let documentsRepo: typeof import('@/lib/documents/repository')
  let changeOf: typeof import('@/lib/files/state-mapping').changeOf
  let decisionsRepo: typeof import('@/lib/upload-screening/repository')
  let projectId: string

  const inTenant = <T>(organizationId: string, run: () => Promise<T>): Promise<T> =>
    withTenant({ organizationId, userId: USER }, run)

  async function insertDocument(
    filename: string,
    status: string,
    extra: { hash?: string; batch?: string; folderId?: string | null } = {}
  ): Promise<string> {
    const metadata = JSON.stringify({ filesFile: FILE_ID, filesRound: 0 })
    const rows = await inTenant(ORG, () =>
      db.execute<{ id: string }>(sql`
        INSERT INTO documents
          (organization_id, created_by, filename, file_id, collection_name, status, scope, project_id,
           upload_batch_id, content_hash, folder_id, metadata)
        VALUES
          (${ORG}, ${USER}, ${filename}, ${FILE_ID}::uuid, 'coll_uploads', ${status}, 'project', ${projectId}::uuid,
           ${extra.batch ?? BATCH}::uuid, ${extra.hash ?? null}, ${extra.folderId ?? null}::uuid, ${metadata}::jsonb)
        RETURNING id
      `)
    )
    return String(Array.from(rows)[0]?.id)
  }

  async function hold(id: string, revision: number, found: FilesFound = 'term'): Promise<boolean> {
    const told = held()
    if (told.state !== 'held') throw new Error('the fixture is no hold')
    const verdict =
      found === 'term'
        ? told.verdict
        : { ...told.verdict, reasons: [{ kind: found, count: 1, pages: [1], pages_truncated: false, sample: null }] }
    const document = filesDocument(id, { state: 'held', verdict }, { revision })
    return (await documentsRepo.applyFilesState(ORG, id, revision, (row) => changeOf(row, document))) !== null
  }

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    const context = await import('@/lib/db/tenant-context')
    withTenant = context.withTenant
    withPlatformAccess = context.withPlatformAccess
    db = (await import('@/lib/db')).getDb()
    repo = await import('./repository')
    documentsRepo = await import('@/lib/documents/repository')
    changeOf = (await import('@/lib/files/state-mapping')).changeOf
    decisionsRepo = await import('@/lib/upload-screening/repository')
    const rows = await inTenant(ORG, () =>
      db.execute<{ id: string }>(sql`
        INSERT INTO projects (organization_id, name, created_by, collection_name)
        VALUES (${ORG}, 'Uploads', ${USER}, 'coll_uploads')
        RETURNING id
      `)
    )
    projectId = String(Array.from(rows)[0]?.id)
    await repo.insertUploadBatch({
      id: BATCH,
      organizationId: ORG,
      createdBy: USER,
      scope: 'project',
      projectId,
      expectedCount: 2,
      excluded: [{ term: 'Rechnung', count: 1 }],
    })
  })

  afterAll(async () => {
    await inTenant(ORG, () => db.execute(sql`DELETE FROM documents WHERE organization_id = ${ORG}`))
    await inTenant(ORG, () => db.execute(sql`DELETE FROM projects WHERE organization_id = ${ORG}`))
  })

  it('is invisible to another organization', async () => {
    expect(await repo.findUploadBatch(OTHER_ORG, BATCH)).toBeNull()
    const seen = await inTenant(OTHER_ORG, () =>
      db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM upload_batches WHERE id = ${BATCH}::uuid`)
    )
    expect(Number(Array.from(seen)[0]?.n)).toBe(0)
  })

  it('lists an unfinished upload to the one who started it alone, and only a recent one', async () => {
    const yesterday = new Date(Date.now() - 86_400_000)
    const listed = async (organizationId: string, userId: string, since = yesterday) => (await repo.listOwnOpenBatches(organizationId, userId, since, 10)).map((row) => row.id)
    expect(await listed(ORG, USER)).toContain(BATCH)
    expect(await listed(ORG, 'user_colleague')).toEqual([])
    expect(await listed(OTHER_ORG, USER)).toEqual([])
    expect(await listed(ORG, USER, new Date(Date.now() + 60_000))).toEqual([])
  })

  it('does not complete while unsealed, nor while a document is in flight, and completes once', async () => {
    const reading = await insertDocument('a.pdf', 'pending')
    await insertDocument('b.pdf', 'completed')

    expect(await repo.completeSettledBatches(ORG, [BATCH], new Date())).toEqual([])

    expect(await repo.sealUploadBatch(ORG, BATCH, 'someone-else', { unchanged: 0, failed: 0 }, new Date())).toBe(false)
    expect(await repo.sealUploadBatch(ORG, BATCH, USER, { unchanged: 1, failed: 0 }, new Date())).toBe(true)
    expect(await repo.sealUploadBatch(ORG, BATCH, USER, { unchanged: 1, failed: 0 }, new Date())).toBe(false)
    expect(await repo.completeSettledBatches(ORG, [BATCH], new Date())).toEqual([])

    expect(await hold(reading, 1)).toBe(true)
    expect(await hold(reading, 1)).toBe(false)
    const completed = await repo.completeSettledBatches(ORG, [BATCH], new Date())
    expect(completed.map((batch) => batch.id)).toEqual([BATCH])
    expect(completed[0]?.excluded).toEqual([{ term: 'Rechnung', count: 1 }])

    expect(await repo.completeSettledBatches(ORG, [BATCH], new Date())).toEqual([])
    expect(await repo.batchIdsOfDocuments(ORG, [reading])).toEqual([BATCH])
  })

  it('writes a hold once per revision, and records one decision per hold', async () => {
    const id = await insertDocument('lohn.pdf', 'pending')
    const decisions = async () =>
      Array.from(
        await inTenant(ORG, () =>
          db.execute<{
            job_id: string
            reasons: string
            checked: string
            filename: string
            uploaded_by: string
            folder_id: string | null
          }>(sql`
            SELECT job_id, reasons, checked, filename, uploaded_by, folder_id FROM document_quarantine_decisions
            WHERE document_id = ${id}::uuid ORDER BY decided_at, job_id
          `)
        )
      )

    expect(await hold(id, 1)).toBe(true)
    expect(await hold(id, 1)).toBe(false)
    expect(await decisions()).toEqual([
      { job_id: 'files:1', reasons: 'term:Lohnzettel', checked: 'full', filename: 'lohn.pdf', uploaded_by: USER, folder_id: null },
    ])

    await inTenant(ORG, () => db.execute(sql`UPDATE documents SET content_hash = 'sha256:lohn' WHERE id = ${id}::uuid`))
    expect(
      await documentsRepo.markScreeningReleased(id, ORG, {
        contentHash: 'sha256:lohn',
        releasedBy: USER,
        releasedAt: new Date(),
      })
    ).toBe(true)
    expect(await hold(id, 1)).toBe(false)
    expect(await decisions()).toHaveLength(1)

    expect(await hold(id, 2)).toBe(true)
    expect((await decisions()).map((row) => row.job_id)).toEqual(['files:1', 'files:2'])
  })

  it('keeps a decision owed until it is marked audited, once, and never rewritten', async () => {
    const id = await insertDocument('konto.pdf', 'pending')
    expect(await hold(id, 1, 'iban')).toBe(true)

    const [owed] = await decisionsRepo.listOwedQuarantineDecisions(ORG, [id])
    expect(owed).toMatchObject({ documentId: id, jobId: 'files:1', reasons: 'iban', auditedAt: null })
    expect(await decisionsRepo.listOwedQuarantineDecisions(OTHER_ORG, [id])).toEqual([])
    const found = await withPlatformAccess('test: the quarantine audit sweep', () =>
      decisionsRepo.listOwedQuarantineDecisionsBetween(new Date(Date.now() - 60_000), new Date(Date.now() + 60_000), 50)
    )
    expect(found.map((row) => row.id)).toContain(owed.id)

    await inTenant(ORG, () => db.execute(sql`DELETE FROM documents WHERE id = ${id}::uuid`))
    expect(await decisionsRepo.listOwedQuarantineDecisions(ORG, [id])).toHaveLength(1)

    expect(await decisionsRepo.markQuarantineDecisionAudited(OTHER_ORG, owed.id, new Date())).toBe(false)
    expect(await decisionsRepo.markQuarantineDecisionAudited(ORG, owed.id, new Date())).toBe(true)
    expect(await decisionsRepo.markQuarantineDecisionAudited(ORG, owed.id, new Date())).toBe(false)
    expect(await decisionsRepo.listOwedQuarantineDecisions(ORG, [id])).toEqual([])

    await expect(
      inTenant(ORG, () => db.execute(sql`UPDATE document_quarantine_decisions SET reasons = 'x' WHERE id = ${owed.id}::uuid`))
    ).rejects.toThrow()
    await expect(
      inTenant(ORG, () => db.execute(sql`DELETE FROM document_quarantine_decisions WHERE id = ${owed.id}::uuid`))
    ).rejects.toThrow()
  })

  it('keeps a hold untold until its reviewers are noted as told, once, and within the organization', async () => {
    const id = await insertDocument('told.pdf', 'pending')
    expect(await hold(id, 1)).toBe(true)
    const untold = async () =>
      (
        await withPlatformAccess('test: the quarantine notice sweep', () =>
          decisionsRepo.listUntoldQuarantineDecisions(new Date(Date.now() - 60_000), new Date(Date.now() + 60_000), 50)
        )
      ).filter((row) => row.documentId === id)
    const [decision] = await untold()
    expect(decision).toMatchObject({ toldAt: null })
    await decisionsRepo.markQuarantineDecisionAudited(ORG, decision.id, new Date())

    await decisionsRepo.markQuarantineReviewersTold(OTHER_ORG, [id], new Date())
    expect(await untold()).toHaveLength(1)
    await decisionsRepo.markQuarantineReviewersTold(ORG, [id], new Date())
    expect(await untold()).toEqual([])

    await expect(
      inTenant(ORG, () => db.execute(sql`UPDATE document_quarantine_decisions SET told_at = NULL WHERE id = ${decision.id}::uuid`))
    ).rejects.toThrow()
  })

  it('notes when a batch last took a file, within the organization', async () => {
    const batch = '7c1f0f8e-0b6a-4f41-9d3b-5a0b2f9e1a04'
    await repo.insertUploadBatch({ id: batch, organizationId: ORG, createdBy: USER, scope: 'project', projectId, expectedCount: 1 })
    const at = new Date('2026-10-01T12:00:00Z')
    await repo.markUploadBatchActive(OTHER_ORG, batch, at)
    expect((await repo.findUploadBatch(ORG, batch))?.lastActivityAt).toBeNull()
    await repo.markUploadBatchActive(ORG, batch, at)
    expect((await repo.findUploadBatch(ORG, batch))?.lastActivityAt).toEqual(at)
  })

  it('deletes the spent decisions, on the platform role only, and keeps what is still owed', async () => {
    const decide = async (label: string, decidedAt: string, auditedAt: string | null, toldAt = auditedAt): Promise<string> => {
      const rows = await inTenant(ORG, () =>
        db.execute<{ id: string }>(sql`
          INSERT INTO document_quarantine_decisions
            (organization_id, document_id, job_id, decided_at, scope, project_id, filename, uploaded_by, audited_at, told_at)
          VALUES
            (${ORG}, gen_random_uuid(), ${label}, ${decidedAt}::timestamptz, 'project', ${projectId}::uuid,
             ${`${label}.pdf`}, ${USER}, ${auditedAt}::timestamptz, ${toldAt}::timestamptz)
          RETURNING id
        `)
      )
      return String(Array.from(rows)[0]?.id)
    }
    const now = Date.now()
    const ago = (days: number) => new Date(now - days * 24 * 60 * 60_000).toISOString()
    const owed = await decide('owed', ago(1), null)
    const audited = await decide('audited', ago(0), ago(0))
    const expired = await decide('expired', ago(8), null)
    const untold = await decide('untold', ago(0), ago(0), null)
    const window = new Date(now - 7 * 24 * 60 * 60_000)
    const remaining = async () =>
      Array.from(
        await inTenant(ORG, () =>
          db.execute<{ id: string }>(sql`
            SELECT id FROM document_quarantine_decisions
            WHERE id IN (${sql.join([owed, audited, expired, untold].map((id) => sql`${id}::uuid`), sql`, `)})
          `)
        )
      ).map((row) => String(row.id))

    await expect(inTenant(ORG, () => decisionsRepo.deleteSpentQuarantineDecisions(window, 500))).rejects.toThrow()
    expect((await remaining()).sort()).toEqual([owed, audited, expired, untold].sort())

    const deleted = await withPlatformAccess('test: the quarantine decisions retention', () =>
      decisionsRepo.deleteSpentQuarantineDecisions(window, 500)
    )
    expect(deleted).toBeGreaterThanOrEqual(2)
    expect((await remaining()).sort()).toEqual([owed, untold].sort())
  })

  it('reopens a completion its uploader was not told of, and only the one it wrote', async () => {
    const batch = '7c1f0f8e-0b6a-4f41-9d3b-5a0b2f9e1a03'
    await repo.insertUploadBatch({ id: batch, organizationId: ORG, createdBy: USER, scope: 'project', projectId, expectedCount: 1 })
    await insertDocument('reopen.pdf', 'completed', { batch })
    expect(await repo.sealUploadBatch(ORG, batch, USER, { unchanged: 0, failed: 0 }, new Date())).toBe(true)
    const completedAt = new Date()
    expect((await repo.completeSettledBatches(ORG, [batch], completedAt)).map((row) => row.id)).toEqual([batch])

    await repo.reopenCompletedBatches(OTHER_ORG, [batch], completedAt)
    await repo.reopenCompletedBatches(ORG, [batch], new Date(completedAt.getTime() + 1))
    expect((await repo.findUploadBatch(ORG, batch))?.completedAt).not.toBeNull()

    await repo.reopenCompletedBatches(ORG, [batch], completedAt)
    expect((await repo.findUploadBatch(ORG, batch))?.completedAt).toBeNull()
    expect((await repo.completeSettledBatches(ORG, [batch], new Date())).map((row) => row.id)).toEqual([batch])
  })

  it("tells when a job's batch last took a file in, and seals it announcing what it took", async () => {
    const JOB_BATCH = '7c1f0f8e-0b6a-4f41-9d3b-5a0b2f9e1a02'
    await repo.insertUploadBatch({
      id: JOB_BATCH,
      organizationId: ORG,
      createdBy: USER,
      scope: 'project',
      projectId,
      expectedCount: 0,
      excluded: [],
    })
    expect(await repo.latestBatchDocumentAt(ORG, JOB_BATCH)).toBeNull()
    await inTenant(ORG, () =>
      db.execute(sql`
        INSERT INTO documents
          (organization_id, created_by, filename, file_id, collection_name, status, scope, project_id,
           upload_batch_id, created_at, updated_at)
        VALUES
          (${ORG}, ${USER}, 'mail-1.md', gen_random_uuid(), 'coll_uploads', 'pending', 'project', ${projectId}::uuid,
           ${JOB_BATCH}::uuid, '2026-10-01T10:00:00Z', '2026-10-01T10:00:00Z'),
          (${ORG}, ${USER}, 'replaced.md', gen_random_uuid(), 'coll_uploads', 'pending', 'project', ${projectId}::uuid,
           ${JOB_BATCH}::uuid, '2026-08-01T11:00:00Z', '2026-10-01T11:00:00Z')
      `)
    )
    expect((await repo.latestBatchDocumentAt(ORG, JOB_BATCH))?.toISOString()).toBe('2026-10-01T11:00:00.000Z')
    expect(await repo.latestBatchDocumentAt(OTHER_ORG, JOB_BATCH)).toBeNull()

    expect(await repo.sealUploadBatch(ORG, JOB_BATCH, USER, { unchanged: 0, failed: 0, expected: 2 }, new Date())).toBe(true)
    expect(await repo.findUploadBatch(ORG, JOB_BATCH)).toMatchObject({ expectedCount: 2, sealedAt: expect.any(Date) })
  })

  it('lists every document of an upload of more than five hundred files', async () => {
    const batch = '7c1f0f8e-0b6a-4f41-9d3b-5a0b2f9e1a06'
    await repo.insertUploadBatch({ id: batch, organizationId: ORG, createdBy: USER, scope: 'project', projectId, expectedCount: 620 })
    await inTenant(ORG, () =>
      db.execute(sql`
        INSERT INTO documents
          (organization_id, created_by, filename, file_id, collection_name, status, scope, project_id, upload_batch_id)
        SELECT ${ORG}, ${USER}, 'Blatt ' || n || '.pdf', gen_random_uuid(), 'coll_uploads', 'completed', 'project',
               ${projectId}::uuid, ${batch}::uuid
        FROM generate_series(1, 620) AS n
      `)
    )
    expect(await repo.listBatchDocuments(ORG, batch, memberReader(USER))).toHaveLength(620)
  })

  it('adds name-check stops to a batch by term, summed, until it is sealed', async () => {
    const batch = '7c1f0f8e-0b6a-4f41-9d3b-5a0b2f9e1a05'
    await repo.insertUploadBatch({
      id: batch,
      organizationId: ORG,
      createdBy: USER,
      scope: 'project',
      projectId,
      expectedCount: 2,
      excluded: [{ term: 'Rechnung', count: 2 }],
    })

    expect(await repo.addUploadBatchExclusions(ORG, batch, 'someone-else', [{ term: 'Vertrag', count: 1 }])).toBe(false)
    expect(await repo.addUploadBatchExclusions(OTHER_ORG, batch, USER, [{ term: 'Vertrag', count: 1 }])).toBe(false)
    expect(await repo.addUploadBatchExclusions(ORG, batch, USER, [{ term: 'Vertrag', count: 1 }])).toBe(true)
    expect(await repo.addUploadBatchExclusions(ORG, batch, USER, [{ term: 'Rechnung', count: 1 }])).toBe(true)
    expect((await repo.findUploadBatch(ORG, batch))?.excluded).toEqual([
      { term: 'Rechnung', count: 3 },
      { term: 'Vertrag', count: 1 },
    ])

    expect(
      await repo.sealUploadBatch(
        ORG,
        batch,
        USER,
        { unchanged: 0, failed: 0, excluded: [{ term: 'Personal', count: 2 }, { term: 'Vertrag', count: 1 }] },
        new Date()
      )
    ).toBe(true)
    expect((await repo.findUploadBatch(ORG, batch))?.excluded).toEqual([
      { term: 'Rechnung', count: 3 },
      { term: 'Vertrag', count: 2 },
      { term: 'Personal', count: 2 },
    ])
    expect(await repo.addUploadBatchExclusions(ORG, batch, USER, [{ term: 'Spät', count: 1 }])).toBe(false)
  })

  it('refuses a completed-but-unsealed batch at the CHECK, whatever the writer', async () => {
    await expect(
      inTenant(ORG, () =>
        db.execute(sql`
          INSERT INTO upload_batches (id, organization_id, created_by, scope, project_id, expected_count, completed_at)
          VALUES (gen_random_uuid(), ${ORG}, ${USER}, 'project', ${projectId}::uuid, 1, now())
        `)
      )
    ).rejects.toThrow()
  })

  it("opens a batch with every effect of a person's upload, and keeps the quieter ones a caller set", async () => {
    expect(await repo.findUploadBatch(ORG, BATCH)).toMatchObject({
      announcesCompletion: true,
      reviewsFiling: true,
      startsIntake: true,
      revisionNotice: 'all',
    })
    const quiet = '7c1f0f8e-0b6a-4f41-9d3b-5a0b2f9e1a83'
    await repo.insertUploadBatch({
      id: quiet,
      organizationId: ORG,
      createdBy: USER,
      scope: 'project',
      projectId,
      expectedCount: 1,
      announcesCompletion: false,
      reviewsFiling: false,
      startsIntake: false,
      revisionNotice: 'marks_only',
    })
    expect(await repo.findUploadBatch(ORG, quiet)).toMatchObject({
      announcesCompletion: false,
      reviewsFiling: false,
      startsIntake: false,
      revisionNotice: 'marks_only',
    })
    expect(await repo.findBatchSettleEffects(ORG, [BATCH, quiet])).toEqual(
      new Map([
        [BATCH, { revisionNotice: 'all' }],
        [quiet, { revisionNotice: 'marks_only' }],
      ])
    )
    expect(await repo.findBatchSettleEffects(OTHER_ORG, [quiet])).toEqual(new Map())
  })

  it('refuses an unknown revision notice at the CHECK', async () => {
    await expect(
      inTenant(ORG, () =>
        db.execute(sql`
          INSERT INTO upload_batches (id, organization_id, created_by, scope, project_id, expected_count, revision_notice)
          VALUES (gen_random_uuid(), ${ORG}, ${USER}, 'project', ${projectId}::uuid, 1, 'nobody')
        `)
      )
    ).rejects.toThrow()
  })

  it('releases only the quarantined row whose bytes the reviewer saw', async () => {
    const id = await insertDocument('honorar.pdf', 'quarantined', { hash: 'sha256:seen' })
    const release = (contentHash: string) =>
      documentsRepo.markScreeningReleased(id, ORG, { contentHash, releasedBy: 'reviewer', releasedAt: new Date() })

    expect(await release('sha256:other')).toBe(false)
    expect(await release('sha256:seen')).toBe(true)
    expect(await release('sha256:seen')).toBe(false)

    const row = await documentsRepo.findDocumentInOrg(id, ORG, internalRead('ingest'))
    expect(row).toMatchObject({
      status: 'uploaded' as const,
      screeningOutcome: 'released',
      screeningReleasedHash: 'sha256:seen',
      screeningReleasedBy: 'reviewer',
    })
  })

  it('refuses a half-recorded release at the CHECK', async () => {
    const id = await insertDocument('half.pdf', 'quarantined', { hash: 'sha256:x' })
    await expect(
      inTenant(ORG, () => db.execute(sql`UPDATE documents SET screening_released_by = 'r' WHERE id = ${id}::uuid`))
    ).rejects.toThrow()
  })

  it('pages the quarantine newest first, with ties on the timestamp broken by id, each row once', async () => {
    const ids = await Promise.all(['q1.pdf', 'q2.pdf', 'q3.pdf'].map((name) => insertDocument(name, 'quarantined')))
    await inTenant(ORG, () =>
      db.execute(sql`
        UPDATE documents SET updated_at = '2026-10-01T10:00:00Z'
        WHERE id IN (${sql.join(ids.slice(0, 2).map((id) => sql`${id}::uuid`), sql`, `)})
      `)
    )
    await inTenant(ORG, () =>
      db.execute(sql`UPDATE documents SET updated_at = '2026-10-01T09:00:00Z' WHERE id = ${ids[2]}::uuid`)
    )

    const seen: string[] = []
    let cursor: QuarantineCursor | null = null
    for (let page = 0; page < 10; page += 1) {
      const rows: Document[] = (await documentsRepo.listQuarantinedDocuments(ORG, cursor)).filter((row) =>
        ids.includes(row.id)
      )
      if (rows.length === 0) break
      const first: Document = rows[0]
      seen.push(first.id)
      cursor = { updatedAt: new Date(first.updatedAt), id: first.id }
    }

    expect([...seen].sort()).toEqual([...ids].sort())
    expect(seen[2]).toBe(ids[2])
  })

  it('records the folder a quarantined document was filed in, so the trail can withhold its name', async () => {
    const folders = await inTenant(ORG, () =>
      db.execute<{ id: string }>(sql`
        INSERT INTO project_folders (organization_id, project_id, name, path)
        VALUES (${ORG}, ${projectId}::uuid, 'Personal Quarantäne', 'Personal Quarantäne')
        RETURNING id
      `)
    )
    const folderId = String(Array.from(folders)[0]?.id)
    const id = await insertDocument('gehalt.pdf', 'pending', { folderId })

    expect(await hold(id, 1)).toBe(true)

    const rows = await inTenant(ORG, () =>
      db.execute<{ folder_id: string | null }>(sql`
        SELECT folder_id FROM document_quarantine_decisions WHERE document_id = ${id}::uuid
      `)
    )
    expect(Array.from(rows)).toEqual([{ folder_id: folderId }])
  })

  it("leaves a batch's documents in a hidden folder uncounted, with the listing's own predicate", async () => {
    const batch = '7c1f0f8e-0b6a-4f41-9d3b-5a0b2f9e1a04'
    await repo.insertUploadBatch({ id: batch, organizationId: ORG, createdBy: USER, scope: 'project', projectId, expectedCount: 3 })
    const folders = await inTenant(ORG, () =>
      db.execute<{ id: string }>(sql`
        INSERT INTO project_folders (organization_id, project_id, name, path)
        VALUES (${ORG}, ${projectId}::uuid, 'Honorare', 'Honorare')
        RETURNING id
      `)
    )
    const folderId = String(Array.from(folders)[0]?.id)
    await insertDocument('root.pdf', 'completed', { batch })
    await insertDocument('honorar-1.pdf', 'completed', { batch, folderId })
    await insertDocument('honorar-2.pdf', 'quarantined', { batch, folderId })

    const byStatus = (rows: Awaited<ReturnType<typeof repo.countBatchDocumentsByStatus>>) =>
      Object.fromEntries(rows.map((row) => [row.status, row.count]))

    expect(byStatus(await repo.countBatchDocumentsByStatus(ORG, [batch], { reader: REVIEWER_READER }))).toEqual({ completed: 2, quarantined: 1 })
    expect(byStatus(await repo.countBatchDocumentsByStatus(ORG, [batch], { hiddenFolderIds: [folderId], reader: REVIEWER_READER }))).toEqual({
      completed: 1,
    })

    const named = async (read: Parameters<typeof repo.listFirstBatchFiles>[2], organizationId = ORG) =>
      (await repo.listFirstBatchFiles(organizationId, [batch], read)).map((file) => [file.name, file.folderId])
    expect(await named({ reader: REVIEWER_READER, perBatch: 20 })).toEqual([
      ['root.pdf', null],
      ['honorar-1.pdf', folderId],
      ['honorar-2.pdf', folderId],
    ])
    expect(await named({ reader: REVIEWER_READER, perBatch: 2 })).toHaveLength(2)
    expect(await named({ hiddenFolderIds: [folderId], reader: REVIEWER_READER, perBatch: 20 })).toEqual([['root.pdf', null]])
    expect(await named({ reader: memberReader('user_colleague'), perBatch: 20 })).toEqual([
      ['root.pdf', null],
      ['honorar-1.pdf', folderId],
    ])
    expect(await named({ reader: REVIEWER_READER, perBatch: 20 }, OTHER_ORG)).toEqual([])
  })

  it("pages a project's whole history newest first, ties broken by id, each upload once", async () => {
    const rows = await inTenant(ORG, () =>
      db.execute<{ id: string }>(sql`
        INSERT INTO projects (organization_id, name, created_by, collection_name)
        VALUES (${ORG}, 'Many uploads', ${USER}, 'coll_many_uploads')
        RETURNING id
      `)
    )
    const many = String(Array.from(rows)[0]?.id)
    const total = repo.UPLOAD_HISTORY_LIMIT + 7
    await inTenant(ORG, () =>
      db.execute(sql`
        INSERT INTO upload_batches (id, organization_id, created_by, scope, project_id, expected_count, created_at)
        SELECT gen_random_uuid(), ${ORG}, ${USER}, 'project', ${many}::uuid, 1,
               timestamptz '2026-10-01T12:00:00.123Z' - make_interval(mins => n - CASE WHEN n = ${repo.UPLOAD_HISTORY_LIMIT} THEN 1 ELSE 0 END)
        FROM generate_series(0, ${total - 1}) AS n
      `)
    )

    const seen: string[] = []
    let cursor: Awaited<ReturnType<typeof repo.listProjectUploadBatchPage>>['nextCursor'] = null
    let pages = 0
    do {
      const page: Awaited<ReturnType<typeof repo.listProjectUploadBatchPage>> = await repo.listProjectUploadBatchPage(
        ORG,
        many,
        cursor ? { cursor } : {}
      )
      expect(page.batches.length).toBeLessThanOrEqual(repo.UPLOAD_HISTORY_LIMIT)
      seen.push(...page.batches.map((batch) => batch.id))
      cursor = page.nextCursor
      pages += 1
    } while (cursor && pages < 10)

    expect(pages).toBe(2)
    expect(seen).toHaveLength(total)
    expect(new Set(seen).size).toBe(total)
    const ordered = await inTenant(ORG, () =>
      db.execute<{ id: string }>(sql`
        SELECT id FROM upload_batches WHERE project_id = ${many}::uuid ORDER BY created_at DESC, id ASC
      `)
    )
    expect(seen).toEqual(Array.from(ordered).map((row) => String(row.id)))

    const since = async (day: string) =>
      (await repo.listProjectUploadBatchPage(ORG, many, { since: { day, timeZone: 'Pacific/Fiji' } })).batches.length
    expect(await since('2026-10-01')).toBe(repo.UPLOAD_HISTORY_LIMIT)
    expect(await since('2026-10-02')).toBe(1)
    expect(await since('2026-10-03')).toBe(0)
  })
})
