/**
 * @vitest-environment node
 *
 *   bash scripts/rls-test-db.sh --only bff/files/adopt-stored.integration.spec.ts
 *
 * Runs in a database of its own (`files-adoption` in `rls-test-db.sh`): the move
 * reads every organization's rows, as it does on a deploy.
 */

import { randomUUID } from 'node:crypto'
import { sql, type SQL } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const url = process.env.TEST_DATABASE_URL
const STAMP = Date.now().toString(36)
const ORG = `org_adopt_${STAMP}`
const USER = 'user_adopt'
const BUCKET = `grid-org-adopt-${STAMP}`

const service = vi.hoisted(() => ({
  held: new Set<string>(),
  stored: new Map<string, { home: string; contentType: string; bucket: string | null; key: string }>(),
  forgotten: [] as string[],
  declared: [] as string[],
  declaring: [] as unknown[],
}))

const captureServer = vi.hoisted(() => vi.fn(() => true))

vi.mock('@/lib/analytics/posthog-server', () => ({ captureServer, getPosthogServer: () => null }))

vi.mock('@/lib/files/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/files/client')>()
  return {
    ...actual,
    files: {
      adopt: vi.fn(async (_organizationId: string, id: string, adopted: { key: string; bucket: string | null; home: string; contentType: string }) => {
        if (service.stored.has(id)) return true
        const at = `${adopted.bucket}/${adopted.key}`
        if (!service.held.has(at)) return false
        service.held.delete(at)
        service.stored.set(id, adopted)
        return true
      }),
      adoptable: vi.fn(async (_organizationId: string, old: { key: string; bucket: string | null }) => service.held.has(`${old.bucket}/${old.key}`)),
      file: vi.fn(async (_organizationId: string, id: string) => (service.stored.has(id) ? { id } : null)),
      forgetFile: vi.fn(async (_organizationId: string, id: string) => {
        service.forgotten.push(id)
        service.stored.delete(id)
      }),
    },
  }
})

vi.mock('@/lib/documents/declare-changed', () => ({
  declareOrLeaveToReconcile: vi.fn(async (_organizationId: string, ids: readonly string[], _what: string, declaring: unknown) => {
    service.declared.push(...ids)
    service.declaring.push(declaring)
    return true
  }),
}))

describe('the move of stored objects is not silently skipped in CI', () => {
  it('has a database to run against', () => {
    if (!process.env.RLS_SUITE_REQUIRED) return
    expect(url, 'TEST_DATABASE_URL is unset: check `task db:test:rls`.').toBeTruthy()
  })
})

describe.skipIf(!url)('moving the bytes rows hold under an old key into files of the service', () => {
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let withPlatformAccess: typeof import('@/lib/db/tenant-context').withPlatformAccess
  let adopting: typeof import('./adopt-stored')
  let projectId: string
  let addressId: string

  const run = <T extends Record<string, unknown>>(statement: SQL) => withPlatformAccess('adoption spec', async () => [...(await db.execute<T>(statement))])
  const one = async <T extends Record<string, unknown>>(statement: SQL) => (await run<T>(statement))[0]
  const keyed = (name: string) => `org/${ORG}/project/${projectId}/${name}`
  const left = async () => (await adopting.storedObjectsLeft()).filter((count) => count.after > 0).map((count) => count.store)

  async function seedDocument(key: string): Promise<string> {
    const { id } = await one<{ id: string }>(sql`
      INSERT INTO documents (organization_id, created_by, filename, file_id, collection_name, status, scope, project_id, content_type,
        storage_key, storage_bucket)
      VALUES (${ORG}, ${USER}, ${`${randomUUID()}.pdf`}, NULL, ${`coll_adopt_${STAMP}`}, 'completed', 'project', ${projectId}::uuid,
        'application/pdf', ${key}, ${BUCKET})
      RETURNING id::text`)
    return id
  }

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    withPlatformAccess = (await import('@/lib/db/tenant-context')).withPlatformAccess
    db = (await import('@/lib/db')).getDb()
    adopting = await import('./adopt-stored')
    ;({ id: projectId } = await one<{ id: string }>(sql`
      INSERT INTO projects (organization_id, name, created_by, collection_name)
      VALUES (${ORG}, 'Umzug', ${USER}, ${`coll_adopt_${STAMP}`}) RETURNING id::text AS id`))
    ;({ id: addressId } = await one<{ id: string }>(sql`
      INSERT INTO inbound_mail_addresses (organization_id, project_id, token, created_by)
      VALUES (${ORG}, ${projectId}::uuid, ${STAMP.replace(/[^a-z2-7]/g, 'a').padEnd(12, 'q').slice(-12)}, ${USER}) RETURNING id::text AS id`))
  })

  const announcedFailures = (document: string) =>
    captureServer.mock.calls
      .map((call) => (call as unknown as [{ event: string; organizationId: string; properties: Record<string, unknown> }])[0])
      .filter((sent) => sent.event === 'document_ingest_finished' && sent.properties.document_id === document)

  beforeEach(() => {
    captureServer.mockClear()
    service.held.clear()
    service.stored.clear()
    service.forgotten.length = 0
    service.declared.length = 0
    service.declaring.length = 0
  })

  afterAll(async () => {
    await run(sql`DELETE FROM projects WHERE organization_id = ${ORG}`)
  })

  it('reads and writes every old key column the schema still has', async () => {
    for (const store of adopting.STORES) {
      const nobody = { id: randomUUID(), organization_id: ORG, key: 'nowhere', bucket: null, media: null }
      await withPlatformAccess('adoption spec', () => adopting.settle(store, nobody, randomUUID()))
      await withPlatformAccess('adoption spec', () => adopting.settle(store, nobody, null))
    }
    expect((await adopting.storedObjectsLeft()).map((count) => count.store)).toEqual(adopting.STORES.map((store) => `${store.table}.${store.key}`))
  })

  it('moves a document and its version that share one object into one file, under the project, and declares the document', async () => {
    const key = keyed('plan.pdf')
    service.held.add(`${BUCKET}/${key}`)
    const document = await seedDocument(key)
    const { id: version } = await one<{ id: string }>(sql`
      INSERT INTO document_versions (organization_id, document_id, project_id, version_number, state, file_id, created_by, storage_key, storage_bucket)
      VALUES (${ORG}, ${document}::uuid, ${projectId}::uuid, 1, 'draft', NULL, ${USER}, ${key}, ${BUCKET}) RETURNING id::text AS id`)

    const counts = await adopting.adoptStoredObjects()

    const fileId = adopting.fileIdOf(ORG, BUCKET, key)
    expect(counts.find((count) => count.store === 'documents.storage_key')).toMatchObject({ before: 1, moved: 1, after: 0 })
    expect(counts.find((count) => count.store === 'document_versions.storage_key')).toMatchObject({ before: 1, moved: 1, after: 0 })
    expect(service.stored.get(fileId)).toEqual({ key, bucket: BUCKET, home: `project.${projectId}`, contentType: 'application/pdf' })
    expect(await one(sql`SELECT file_id::text, storage_key FROM documents WHERE id = ${document}::uuid`)).toEqual({ file_id: fileId, storage_key: null })
    expect(await one(sql`SELECT file_id::text, storage_key FROM document_versions WHERE id = ${version}::uuid`)).toEqual({ file_id: fileId, storage_key: null })
    expect(service.declared).toEqual([document])
    expect(service.declaring).toEqual([adopting.READ_BY_THE_SERVICE])
    expect(service.declaring[0]).toMatchObject({ readAgain: true, priority: 'bulk', spentAllowanceKeepsTheReading: true })
    expect(await left()).toEqual([])
  })

  it('lets go of the key of an object that is no longer stored, fails the document as bytes_missing and announces it as found by the copy job', async () => {
    const document = await seedDocument(keyed('lost.pdf'))

    const counts = await adopting.adoptStoredObjects()

    expect(counts.find((count) => count.store === 'documents.storage_key')).toMatchObject({ gone: 1, after: 0 })
    expect(
      await one(sql`SELECT file_id, storage_key, status, error_message, ingest_failure_category, ingest_retryable FROM documents WHERE id = ${document}::uuid`),
    ).toEqual({
      file_id: null,
      storage_key: null,
      status: 'failed',
      error_message: 'bytes_missing',
      ingest_failure_category: 'deterministic',
      ingest_retryable: false,
    })
    expect(announcedFailures(document)).toEqual([
      expect.objectContaining({
        organizationId: ORG,
        properties: expect.objectContaining({ status: 'failed', error_reason: 'bytes_missing', settled_by: 'copy_job' }),
      }),
    ])
    expect(await left()).toEqual([])
  })

  it('leaves a held document with its reviewer when its object is gone', async () => {
    const document = await seedDocument(keyed('held.pdf'))
    await run(sql`UPDATE documents SET status = 'quarantined' WHERE id = ${document}::uuid`)

    await adopting.adoptStoredObjects()

    expect(await one(sql`SELECT storage_key, status FROM documents WHERE id = ${document}::uuid`)).toEqual({ storage_key: null, status: 'quarantined' })
    expect(announcedFailures(document)).toEqual([])
  })

  it('counts the gone objects of a store page by page without moving or changing anything', async () => {
    const there = keyed('there.pdf')
    service.held.add(`${BUCKET}/${there}`)
    const documents = [await seedDocument(there), await seedDocument(keyed('gone-1.pdf')), await seedDocument(keyed('gone-2.pdf'))]
    const store = adopting.storeNamed('documents.storage_key')
    if (!store) throw new Error('the documents store is not named documents.storage_key')

    const first = await adopting.probeStoredObjects(store, null, 2)
    const second = await adopting.probeStoredObjects(store, first.after, 2)

    expect([first.probed + second.probed, first.gone + second.gone, second.after]).toEqual([3, 2, null])
    expect(service.held.has(`${BUCKET}/${there}`)).toBe(true)
    const rows = await run<{ waiting: boolean }>(sql`SELECT storage_key IS NOT NULL AS waiting FROM documents WHERE id = ANY(${`{${documents.join(',')}}`}::uuid[])`)
    expect(rows.every((row) => row.waiting)).toBe(true)
    await adopting.adoptStoredObjects()
  })

  it('counts an object a row of the same key already moved as there, since the move answers it already stored', async () => {
    const shared = keyed('shared.pdf')
    service.stored.set(adopting.fileIdOf(ORG, BUCKET, shared), { home: 'p', contentType: 'application/pdf', bucket: BUCKET, key: shared })
    const document = await seedDocument(shared)
    const store = adopting.storeNamed('documents.storage_key')
    if (!store) throw new Error('the documents store is not named documents.storage_key')

    const probe = await adopting.probeStoredObjects(store, null)
    const counts = await adopting.adoptStoredObjects()

    expect(probe.gone).toBe(0)
    expect(counts.find((count) => count.store === 'documents.storage_key')).toMatchObject({ moved: 1, gone: 0 })
    expect(await one(sql`SELECT file_id IS NOT NULL AS moved FROM documents WHERE id = ${document}::uuid`)).toEqual({ moved: true })
  })

  it('erases the object of a mail that ended before the move, because an ended mail holds no bytes', async () => {
    const mail = randomUUID()
    const raw = `org/${ORG}/project/${projectId}/_inbound-mail/${mail}/raw.eml`
    service.held.add(`${BUCKET}/${raw}`)
    await run(sql`
      INSERT INTO inbound_mails (id, organization_id, project_id, address_id, status, delivery_key, raw_size_bytes, raw_scan_status,
        raw_scanned_at, raw_scan_attempts, dropped_reason, received_at, updated_at, expires_at, raw_storage_key, staging_bucket)
      VALUES (${mail}::uuid, ${ORG}, ${projectId}::uuid, ${addressId}::uuid, 'dropped', md5(random()::text) || md5(random()::text), 4096,
        'clean', now(), 1, 'auto_reply', now(), now(), now() + interval '30 days', ${raw}, ${BUCKET})`)

    const counts = await adopting.adoptStoredObjects()

    const fileId = adopting.fileIdOf(ORG, BUCKET, raw)
    expect(counts.find((count) => count.store === 'inbound_mails.raw_storage_key')).toMatchObject({ erased: 1, after: 0 })
    expect(service.forgotten).toEqual([fileId])
    expect(await one(sql`SELECT raw_file_id, raw_storage_key FROM inbound_mails WHERE id = ${mail}::uuid`)).toEqual({ raw_file_id: null, raw_storage_key: null })
  })

  it('stops at a file service it cannot reach, leaving every row as it was, rather than counting each as failed', async () => {
    const { files, FilesUnreachable } = await import('@/lib/files/client')
    const key = keyed('unreached.pdf')
    service.held.add(`${BUCKET}/${key}`)
    const document = await seedDocument(key)
    const fetchFailed = new TypeError('fetch failed', { cause: Object.assign(new Error('getaddrinfo ENOTFOUND files'), { code: 'ENOTFOUND' }) })
    vi.mocked(files.adopt).mockRejectedValueOnce(new FilesUnreachable('upload', 'ENOTFOUND', fetchFailed))

    await expect(adopting.adoptStoredObjects()).rejects.toBeInstanceOf(FilesUnreachable)

    expect(await one(sql`SELECT file_id, storage_key FROM documents WHERE id = ${document}::uuid`)).toEqual({ file_id: null, storage_key: key })
    expect(service.declared).toEqual([])
    await adopting.adoptStoredObjects()
  })

  it('moves nothing twice: a second run finds every row settled', async () => {
    const key = keyed('twice.pdf')
    service.held.add(`${BUCKET}/${key}`)
    await seedDocument(key)
    await adopting.adoptStoredObjects()

    const again = await adopting.adoptStoredObjects()

    expect(again.every((count) => count.before === 0 && count.moved + count.gone + count.erased + count.failed === 0)).toBe(true)
  })
})
