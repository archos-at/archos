/**
 * @vitest-environment node
 *
 * An IFC document is declared twice: once to start its model extraction, once
 * on the digest the extraction wrote. Against a REAL Postgres, because what
 * settles it is the SQL of the rows those two steps leave behind:
 *
 *   bash scripts/rls-test-db.sh --only bff/files/declaration.integration.spec.ts
 */

import { randomUUID } from 'node:crypto'
import { sql, type SQL } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { FilesDeclaredAs, FilesDocument } from '@/lib/files-contract/types.generated'

const url = process.env.TEST_DATABASE_URL
const STAMP = Date.now().toString(36)
const ORG = `org_declare_ifc_${STAMP}`
const USER = 'user_declare_ifc'

const service = vi.hoisted(() => ({ revisions: new Map<string, number>(), declared: [] as FilesDeclaredAs[], read: new Map<string, FilesDocument>() }))
const captureServer = vi.hoisted(() => vi.fn(() => true))

vi.mock('@/lib/analytics/posthog-server', () => ({ captureServer, getPosthogServer: () => null }))

vi.mock('@/lib/jobs-queue/orchestrator', () => ({ triggerBffJob: vi.fn().mockResolvedValue(undefined) }))
vi.mock('@/lib/files/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/files/client')>()
  const { filesDocument } = await import('@/lib/files/files-document.fixtures')
  const answer = (one: FilesDeclaredAs): FilesDocument => {
    service.declared.push(one)
    const read = service.read.get(one.id)
    if (read && read.file === one.file && read.round === one.round && read.wanted === one.wanted) return read
    const revision = (service.revisions.get(one.id) ?? 0) + 1
    service.revisions.set(one.id, revision)
    return filesDocument(one.id, { state: 'queued' }, { revision, file: one.file, wanted: one.wanted, round: one.round })
  }
  return {
    ...actual,
    files: {
      declareMany: vi.fn(async (_organizationId: string, documents: FilesDeclaredAs[]) => documents.map(answer)),
      declare: vi.fn(async (_organizationId: string, id: string, declared: Omit<FilesDeclaredAs, 'id'>) => answer({ ...declared, id })),
    },
  }
})

describe('the IFC declaration suite is not silently skipped in CI', () => {
  it('has a database to run against', () => {
    if (!process.env.RLS_SUITE_REQUIRED) return
    expect(url, 'TEST_DATABASE_URL is unset: check `task db:test:rls`.').toBeTruthy()
  })
})

describe.skipIf(!url)('a declaration names the file each row holds, or fails the row that holds none', () => {
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let tenancy: typeof import('@/lib/db/tenant-context')
  let declareDocuments: typeof import('./declaration').declareDocuments
  let extraction: typeof import('../bim/extraction-repository')
  let markDocumentIngestFailed: typeof import('../documents/repository/failing').markDocumentIngestFailed
  let searchable: typeof import('./files-document.fixtures').searchable
  let filesDocument: typeof import('./files-document.fixtures').filesDocument
  let projectId: string

  const run = <T extends Record<string, unknown>>(statement: SQL) =>
    tenancy.withPlatformAccess('IFC declaration spec', async () => [...(await db.execute<T>(statement))])

  async function seedIfc(): Promise<string> {
    const [{ id }] = await run<{ id: string }>(sql`
      INSERT INTO documents (organization_id, created_by, filename, file_id, collection_name, status, scope, project_id, content_type, content_hash)
      VALUES (${ORG}, ${USER}, ${`${randomUUID()}.ifc`}, gen_random_uuid(), ${`coll_ifc_${STAMP}`}, 'uploaded', 'project', ${projectId}::uuid,
        'application/x-step', ${`sha256:${'ab'.repeat(32)}`})
      RETURNING id::text`)
    return id
  }

  async function stateOf(id: string) {
    const [row] = await run<{ status: string; job: string | null; file: string | null }>(sql`
      SELECT status, metadata ->> 'bffJobId' AS job, metadata ->> 'filesFile' AS file FROM documents WHERE id = ${id}::uuid`)
    return row
  }

  async function extractModel(documentId: string, digestFileId: string): Promise<void> {
    await tenancy.withSystemReader(ORG, 'rendition', async () => {
      const started = await extraction.startBimModel({ organizationId: ORG, projectId, documentId })
      await extraction.completeBimModel({
        run: started,
        organizationId: ORG,
        summary: { schema: 'IFC4', truncatedAt: null } as never,
        elements: [],
        files: { indexFileId: null, sourceFileId: null, digestFileId },
      })
    })
  }

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    tenancy = await import('@/lib/db/tenant-context')
    db = (await import('@/lib/db')).getDb()
    declareDocuments = (await import('./declaration')).declareDocuments
    extraction = await import('../bim/extraction-repository')
    markDocumentIngestFailed = (await import('../documents/repository/failing')).markDocumentIngestFailed
    ;({ searchable, filesDocument } = await import('./files-document.fixtures'))
    ;[{ id: projectId }] = await run<{ id: string }>(sql`
      INSERT INTO projects (organization_id, name, created_by, collection_name)
      VALUES (${ORG}, 'Modelle', ${USER}, ${`coll_ifc_${STAMP}`}) RETURNING id::text AS id`)
  })

  afterAll(async () => {
    await run(sql`DELETE FROM bff_job_queue WHERE lane = ${ORG}`)
    await run(sql`DELETE FROM bim_models WHERE organization_id = ${ORG}`)
    await run(sql`DELETE FROM documents WHERE organization_id = ${ORG}`)
    await run(sql`DELETE FROM projects WHERE organization_id = ${ORG}`)
  })

  it('declares the digest the job wrote and settles the document as the file service answers', async () => {
    const documentId = await seedIfc()

    await tenancy.withSystemReader(ORG, 'ingestion', () => declareDocuments(ORG, [documentId]))
    const extracting = await stateOf(documentId)
    expect(extracting.status).toBe('processing')
    expect(extracting.job).toEqual(expect.any(String))

    const digest = randomUUID()
    await extractModel(documentId, digest)
    await tenancy.withSystemReader(ORG, 'rendition', () => declareDocuments(ORG, [documentId]))

    expect(service.declared.map((one) => one.file)).toEqual([digest])
    expect(await stateOf(documentId)).toEqual({ status: 'pending', job: null, file: digest })
  })

  it('settles a model the stuck-extraction sweep failed once a declaration answers the read of its digest, at the revision the row already holds', async () => {
    const documentId = await seedIfc()
    await tenancy.withSystemReader(ORG, 'ingestion', () => declareDocuments(ORG, [documentId]))
    const { job } = await stateOf(documentId)
    await run(sql`UPDATE documents SET files_revision = 5 WHERE id = ${documentId}::uuid`)

    const digest = randomUUID()
    await extractModel(documentId, digest)
    await tenancy.withSystemReader(ORG, 'rendition', () => declareDocuments(ORG, [documentId]))
    expect(await stateOf(documentId)).toEqual({ status: 'processing', job, file: digest })

    service.read.set(documentId, filesDocument(documentId, searchable(), { revision: 5, file: digest }))
    await tenancy.withSystemReader(ORG, 'ingestion-recovery', () =>
      markDocumentIngestFailed(documentId, ORG, 'extraction_failed', 'sweep', { backgroundJobId: String(job) }),
    )
    expect((await stateOf(documentId)).status).toBe('failed')

    await tenancy.withSystemReader(ORG, 'ingestion', () => declareDocuments(ORG, [documentId]))

    const [row] = await run<{ status: string; error_message: string | null; files_revision: number }>(
      sql`SELECT status, error_message, files_revision::int AS files_revision FROM documents WHERE id = ${documentId}::uuid`,
    )
    expect(row).toEqual({ status: 'completed', error_message: null, files_revision: 5 })
  })

  it('fails a document whose bytes never reached the file service as bytes_missing that reading again cannot cure, declares nothing for it, and announces the failure as found by the declaration', async () => {
    const [{ id }] = await run<{ id: string }>(sql`
      INSERT INTO documents (organization_id, created_by, filename, file_id, storage_key, collection_name, status, scope, content_type)
      VALUES (${ORG}, ${USER}, 'Übersicht_Baurecht_Wien.jpg', NULL, NULL, ${`archiv_${ORG}`}, 'completed', 'office_shelf', 'image/jpeg')
      RETURNING id::text`)
    const before = service.declared.length

    await tenancy.withSystemReader(ORG, 'ingestion', () => declareDocuments(ORG, [id], { readAgain: true }))

    expect(service.declared.slice(before)).toEqual([])
    const [row] = await run<{ status: string; error_message: string | null; ingest_failure_category: string | null; ingest_retryable: boolean | null }>(
      sql`SELECT status, error_message, ingest_failure_category, ingest_retryable FROM documents WHERE id = ${id}::uuid`,
    )
    expect(row).toEqual({ status: 'failed', error_message: 'bytes_missing', ingest_failure_category: 'deterministic', ingest_retryable: false })
    expect(captureServer).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'document_ingest_finished',
        organizationId: ORG,
        properties: expect.objectContaining({ document_id: id, status: 'failed', error_reason: 'bytes_missing', settled_by: 'declaration' }),
      }),
    )

    captureServer.mockClear()
    await tenancy.withSystemReader(ORG, 'ingestion', () => declareDocuments(ORG, [id]))
    expect(captureServer, 'the nightly sweep declares it again: it has already failed for good').not.toHaveBeenCalled()
  })
})
