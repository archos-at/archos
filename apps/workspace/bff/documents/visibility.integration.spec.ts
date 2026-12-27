/**
 * @vitest-environment node
 *
 * The hold (ADR-0086, amended 2026-10-08) against a REAL Postgres: the one
 * predicate, the one exit from quarantine, and the readers that used to forget.
 *
 *   - `documentVisibleTo` (SQL) and `mayReadDocument` (in memory) answer the
 *     same for every status, verdict, author, uploader and reader. The unit
 *     specs drive the services through the in-memory twin, so this is what
 *     makes them evidence about the database.
 *   - a quarantined row leaves quarantine through a release, or through a
 *     re-screen that lifts nothing (migration 0225), and no other write: the
 *     repository's status writers skip it, and migration 0122's trigger
 *     refuses any other UPDATE that tries.
 *   - the item read, the sharing probe, document roles, the upload history's
 *     counts and the IFC model header each see a held row only as its reader may.
 *
 *   bash scripts/rls-test-db.sh --only bff/documents/visibility.integration.spec.ts
 *
 * `task db:test:rls` (scripts/rls-test-db.sh) builds that database and runs it.
 */

import { and, eq, sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  internalRead,
  isHeldAtRest,
  mayReadDocument,
  memberReader,
  REVIEWER_READER,
  SCREENED_ONLY,
  type DocumentReader,
  type ReadableFacts,
} from './document-reader'
import { filesDocument, held as heldBy, searchable } from '@/lib/files/files-document.fixtures'
import type { FilesDocument, FilesState } from '@/lib/files-contract/types.generated'
import { DECLARED_FILE_KEY, DECLARED_HASH_KEY, DECLARED_ROUND_KEY } from '@/lib/files/state-mapping'


const url = process.env.TEST_DATABASE_URL
const STAMP = Date.now()
const ORG = `org_visibility_${STAMP}`
const UPLOADER = 'user_vis_uploader'
const OTHER = 'user_vis_other'
const COLLECTION = `coll_visibility_${STAMP}`

const STATUSES = ['uploaded', 'pending', 'processing', 'completed', 'failed', 'stored', 'quarantined']
const OUTCOMES = [null, 'clean', 'partial', 'unchecked', 'quarantined', 'released'] as const

type Row = ReadableFacts & { id: string }

describe.skipIf(!url)('the hold on a document, against Postgres', () => {
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let schema: typeof import('@/lib/db/schema')
  let visibility: typeof import('./visibility')
  let repo: typeof import('./repository')
  let failing: typeof import('./repository/failing')
  let ingestState: typeof import('./repository/ingest-state')
  let reconcile: typeof import('./repository/reconcile')
  let mapping: typeof import('@/lib/files/state-mapping')
  let projectId: string
  let revision = 0
  const rows: Row[] = []

  const SCREENED: FilesDocument['reading'] = {
    priority: 'normal',
    facts: { filed_mail: false },
    screening: { check: 'policy' },
  }
  const passed = (): FilesState => searchable({ screened: 'clean' })
  const unscreened = (): FilesState => searchable({ screened: 'unchecked' })

  async function declare(documentId: string): Promise<string> {
    const [row] = await inTenant(() =>
      db.execute<{ file_id: string; content_hash: string | null }>(
        sql`SELECT file_id, content_hash FROM documents WHERE id = ${documentId}::uuid`,
      ),
    )
    await ingestState.stampDeclarations(ORG, [
      {
        documentId,
        metadata: { [DECLARED_FILE_KEY]: row.file_id, [DECLARED_ROUND_KEY]: 0, [DECLARED_HASH_KEY]: row.content_hash },
      },
    ])
    return String(row.file_id)
  }

  async function told(documentId: string, file: string, state: FilesState, reading = SCREENED): Promise<boolean> {
    revision += 1
    const applied = await reconcile.applyFilesState(ORG, documentId, revision, (row) =>
      mapping.changeOf(row, filesDocument(documentId, state, { file, reading })),
    )
    return applied !== null
  }

  const inTenant = <T>(run: () => Promise<T>): Promise<T> => withTenant({ organizationId: ORG, userId: UPLOADER }, run)

  async function insert(fields: {
    scope: 'project' | 'office_shelf'
    status: string
    outcome: (typeof OUTCOMES)[number]
    authoredBy: 'user' | 'agent'
    createdBy: string
    screened?: 'own' | 'earlier' | 'none'
  }): Promise<Row> {
    const n = rows.length
    const agent = fields.authoredBy === 'agent'
    const contentHash = `sha256:${n}`
    const screened = fields.screened ?? 'own'
    const screenedHash = screened === 'own' ? contentHash : screened === 'earlier' ? `sha256:earlier-${n}` : null
    const [row] = await inTenant(() =>
      db.execute<{ id: string }>(sql`
        INSERT INTO documents
          (organization_id, created_by, filename, file_id, collection_name, status, scope, project_id,
           screening_outcome, authored_by, authored_by_producer, authored_by_ref, authored_by_ref_kind, content_hash,
           screened_hash)
        VALUES
          (${ORG}, ${fields.createdBy}, ${`f-${n}.pdf`}, gen_random_uuid(),
           ${fields.scope === 'project' ? COLLECTION : `archiv_${ORG}`}, ${fields.status}, ${fields.scope},
           ${fields.scope === 'project' ? projectId : null}::uuid, ${fields.outcome},
           ${fields.authoredBy}, ${agent ? 'deep_research' : null}, ${agent ? `run-${n}` : null},
           ${agent ? 'backend_job' : null}, ${contentHash}, ${screenedHash})
        RETURNING id
      `)
    )
    const inserted: Row = {
      id: String(row.id),
      status: fields.status,
      authoredBy: fields.authoredBy,
      screeningOutcome: fields.outcome,
      contentHash,
      screenedHash,
      createdBy: fields.createdBy,
      scope: fields.scope,
      projectId: fields.scope === 'project' ? projectId : null,
    }
    rows.push(inserted)
    return inserted
  }

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    withTenant = (await import('@/lib/db/tenant-context')).withTenant
    db = (await import('@/lib/db')).getDb()
    schema = await import('@/lib/db/schema')
    visibility = await import('./visibility')
    repo = await import('./repository')
    failing = await import('./repository/failing')
    ingestState = await import('./repository/ingest-state')
    reconcile = await import('./repository/reconcile')
    mapping = await import('@/lib/files/state-mapping')

    const projects = await inTenant(() =>
      db.execute<{ id: string }>(sql`
        INSERT INTO projects (organization_id, name, created_by, collection_name)
        VALUES (${ORG}, 'Sichtbarkeit', ${UPLOADER}, ${COLLECTION})
        RETURNING id
      `)
    )
    projectId = String(Array.from(projects)[0].id)

    for (const status of STATUSES) {
      for (const outcome of OUTCOMES) {
        for (const createdBy of [UPLOADER, OTHER]) {
          await insert({ scope: 'project', status, outcome, authoredBy: 'user', createdBy })
          await insert({ scope: 'office_shelf', status, outcome, authoredBy: 'user', createdBy })
        }
        await insert({ scope: 'project', status, outcome, authoredBy: 'agent', createdBy: OTHER })
        await insert({ scope: 'project', status, outcome, authoredBy: 'user', createdBy: OTHER, screened: 'earlier' })
        await insert({ scope: 'project', status, outcome, authoredBy: 'user', createdBy: OTHER, screened: 'none' })
        await insert({ scope: 'project', status, outcome, authoredBy: 'agent', createdBy: OTHER, screened: 'earlier' })
      }
    }
  }, 180_000)

  afterAll(async () => {
    if (!db) return
    const { withPlatformAccess } = await import('@/lib/db/tenant-context')
    await withPlatformAccess('test teardown', async () => {
      await db.execute(sql`DELETE FROM document_roles WHERE organization_id = ${ORG}`)
      await db.execute(sql`DELETE FROM bim_check_confirmations WHERE organization_id = ${ORG}`)
      await db.execute(sql`DELETE FROM bim_models WHERE organization_id = ${ORG}`)
      await db.execute(sql`DELETE FROM documents WHERE organization_id = ${ORG}`)
      await db.execute(sql`DELETE FROM projects WHERE organization_id = ${ORG}`)
    })
    const { closeDb } = await import('@/lib/db')
    await closeDb()
  })

  async function visibleIds(reader: DocumentReader): Promise<string[]> {
    const { documents } = schema
    const found = await inTenant(() =>
      db
        .select({ id: documents.id })
        .from(documents)
        .where(and(eq(documents.organizationId, ORG), visibility.documentVisibleTo(reader)))
    )
    return found.map((row) => row.id).sort()
  }

  const READERS: Array<[string, () => DocumentReader]> = [
    ['a member who uploaded some', () => memberReader(UPLOADER)],
    ['a member who uploaded none', () => memberReader('user_vis_nobody')],
    ['a reviewer', () => REVIEWER_READER],
    ['nobody in particular (screened-only)', () => SCREENED_ONLY],
    ['an internal read', () => internalRead('ingest')],
    ['a project reviewer reading the Bürobibliothek as a member', () => ({
      kind: 'shelves',
      project: REVIEWER_READER,
      officeShelf: memberReader(UPLOADER),
    })],
    ['a curator reading the project as a member', () => ({
      kind: 'shelves',
      project: memberReader('user_vis_nobody'),
      officeShelf: REVIEWER_READER,
    })],
    ['the projects grid, reviewing this project', () => ({ kind: 'projects', userId: 'user_vis_nobody', reviewedProjectIds: [projectId] })],
    ['the projects grid, reviewing none', () => ({ kind: 'projects', userId: UPLOADER, reviewedProjectIds: [] })],
    ['the office-wide search, reviewing the office shelf', () => ({
      kind: 'projects',
      userId: 'user_vis_nobody',
      reviewedProjectIds: [],
      reviewsOfficeShelf: true,
    })],
  ]

  it.each(READERS)('answers %s in SQL exactly as in memory', async (_label, reader) => {
    const expected = rows.filter((row) => mayReadDocument(row, reader())).map((row) => row.id).sort()
    expect(await visibleIds(reader())).toEqual(expected)
  })

  it('holds every upload without a passing verdict from a member who did not upload it', async () => {
    const seen = new Set(await visibleIds(memberReader('user_vis_nobody')))
    const held = rows.filter(
      (row) =>
        row.authoredBy === 'user' &&
        (row.status === 'quarantined' ||
          row.screeningOutcome === 'quarantined' ||
          (row.screeningOutcome === null && !['completed'].includes(row.status)))
    )
    expect(held.length).toBeGreaterThan(40)
    expect(held.filter((row) => seen.has(row.id))).toEqual([])
    const pending = rows.find((row) => row.status === 'pending' && row.screeningOutcome === null && row.createdBy === OTHER)
    expect(pending && seen.has(pending.id)).toBe(false)
  })

  it('lists for the reviewers, in SQL, exactly the rows held at rest in memory', async () => {
    const { documents } = schema
    const found = await inTenant(() =>
      db
        .select({ id: documents.id })
        .from(documents)
        .where(and(eq(documents.organizationId, ORG), visibility.heldAtRest()))
    )
    const expected = rows.filter((row) => isHeldAtRest(row)).map((row) => row.id).sort()
    expect(rows.some((row) => row.status === 'failed' && row.screeningOutcome === null && expected.includes(row.id))).toBe(true)
    expect(found.map((row) => row.id).sort()).toEqual(expected)
  })

  it('holds bytes no verdict and no agent write cleared, whoever wrote the row, whatever the verdict says', async () => {
    const seen = new Set(await visibleIds(memberReader('user_vis_nobody')))
    const stale = rows.filter((row) => row.screenedHash !== row.contentHash)
    expect(stale.filter((row) => row.authoredBy === 'agent').length).toBeGreaterThan(10)
    expect(stale.length).toBeGreaterThan(50)
    expect(stale.filter((row) => seen.has(row.id))).toEqual([])
    const agentAsWritten = rows.find(
      (row) => row.authoredBy === 'agent' && row.screenedHash === row.contentHash && row.status === 'pending' && row.screeningOutcome === null,
    )
    expect(agentAsWritten && seen.has(agentAsWritten.id)).toBe(true)
  })

  describe('a verdict names the bytes it judged (migration 0123)', () => {
    const facts = async (id: string) => {
      const [row] = await inTenant(() =>
        db.execute<{ content_hash: string | null; screened_hash: string | null; status: string; hash: string | null }>(sql`
          SELECT content_hash, screened_hash, status, metadata ->> 'ingestContentHash' AS hash FROM documents WHERE id = ${id}::uuid
        `)
      )
      return row
    }

    it('records the declared bytes, writes them with the verdict, and holds bytes swapped in after', async () => {
      const upload = await insert({ scope: 'project', status: 'uploaded', outcome: null, authoredBy: 'user', createdBy: OTHER, screened: 'none' })
      const file = await declare(upload.id)
      expect((await facts(upload.id)).hash).toBe(upload.contentHash)

      await inTenant(() => db.execute(sql`UPDATE documents SET content_hash = 'sha256:swapped' WHERE id = ${upload.id}::uuid`))
      await expect(told(upload.id, file, passed())).resolves.toBe(true)
      const after = await facts(upload.id)
      expect(after).toMatchObject({ status: 'completed', screened_hash: upload.contentHash, content_hash: 'sha256:swapped' })
      await expect(repo.findDocumentInOrg(upload.id, ORG, memberReader(UPLOADER))).resolves.toBeNull()

      await told(upload.id, await declare(upload.id), passed())
      expect((await facts(upload.id)).screened_hash).toBe('sha256:swapped')
      await expect(repo.findDocumentInOrg(upload.id, ORG, memberReader(UPLOADER))).resolves.toMatchObject({ id: upload.id })
    })

    it('releases a failed upload that never had a verdict, and nothing in flight', async () => {
      const failed = await insert({ scope: 'project', status: 'failed', outcome: null, authoredBy: 'user', createdBy: OTHER })
      const inFlight = await insert({ scope: 'project', status: 'processing', outcome: null, authoredBy: 'user', createdBy: OTHER })
      const release = (row: Row) =>
        repo.markScreeningReleased(row.id, ORG, { contentHash: row.contentHash!, releasedBy: UPLOADER, releasedAt: new Date() })
      await expect(release(inFlight)).resolves.toBe(false)
      await expect(release(failed)).resolves.toBe(true)
      await expect(repo.findDocumentInOrg(failed.id, ORG, memberReader(UPLOADER))).resolves.toMatchObject({ id: failed.id })
    })

    it('binds a release to the bytes it released', async () => {
      const held = await insert({ scope: 'project', status: 'quarantined', outcome: 'quarantined', authoredBy: 'user', createdBy: OTHER, screened: 'none' })
      await expect(
        repo.markScreeningReleased(held.id, ORG, { contentHash: held.contentHash!, releasedBy: UPLOADER, releasedAt: new Date() }),
      ).resolves.toBe(true)
      expect((await facts(held.id)).screened_hash).toBe(held.contentHash)
      await expect(repo.findDocumentInOrg(held.id, ORG, memberReader(UPLOADER))).resolves.toMatchObject({ id: held.id })
    })
  })

  describe('a version records the verdict on its own bytes (migration 0131)', () => {
    let versions: typeof import('./version-repository')
    let reader: typeof import('./document-reader')

    beforeAll(async () => {
      versions = await import('./version-repository')
      reader = await import('./document-reader')
    })

    async function upload(documentId: string, hash: string): Promise<void> {
      await inTenant(() => versions.insertPublishedVersion({
        organizationId: ORG,
        documentId,
        projectId,
        state: 'published',
        fileId: crypto.randomUUID(),
        contentType: 'application/pdf',
        fileSize: 10,
        contentHash: hash,
        createdBy: OTHER,
        approvedBy: OTHER,
        approvedAt: new Date(),
        publishedBy: OTHER,
        publishedAt: new Date(),
      }))
      await inTenant(() =>
        db.execute(sql`
          UPDATE documents SET status = 'uploaded', screening_outcome = NULL, screened_hash = NULL
          WHERE id = ${documentId}::uuid
        `)
      )
    }

    async function screen(documentId: string, verdict: 'clean' | 'quarantined'): Promise<void> {
      const file = await declare(documentId)
      await expect(told(documentId, file, verdict === 'clean' ? passed() : heldBy())).resolves.toBe(true)
    }

    const verdicts = async (documentId: string) =>
      (await inTenant(() => versions.listDocumentVersions(documentId, ORG))).map(
        (version) => `${version.versionNumber}:${version.state}=${version.screenedHash ?? '-'}`,
      )

    async function readableByAMember(documentId: string): Promise<number[]> {
      const document = await repo.findDocumentInOrg(documentId, ORG, memberReader('user_vis_nobody'))
      if (!document) return []
      const rows = await inTenant(() => versions.listDocumentVersions(documentId, ORG))
      return rows.filter((version) => reader.versionBytesPassedScreening(document, version)).map((version) => version.versionNumber)
    }

    it('is written by the reconcile and a release with the item, and an earlier screened upload stays readable', async () => {
      const item = await insert({ scope: 'project', status: 'uploaded', outcome: null, authoredBy: 'user', createdBy: OTHER, screened: 'none' })
      const first = `sha256:first-${STAMP}`
      const held = `sha256:held-${STAMP}`
      const unread = `sha256:unread-${STAMP}`
      const latest = `sha256:latest-${STAMP}`

      await upload(item.id, first)
      await screen(item.id, 'clean')
      expect(await verdicts(item.id)).toEqual([`1:published=${first}`])

      await upload(item.id, held)
      await screen(item.id, 'quarantined')
      expect(await verdicts(item.id)).toEqual([`1:superseded=${first}`, '2:published=-'])

      const releasedAt = new Date()
      await expect(repo.markScreeningReleased(item.id, ORG, { contentHash: held, releasedBy: UPLOADER, releasedAt })).resolves.toBe(true)
      expect(await verdicts(item.id)).toEqual([`1:superseded=${first}`, `2:published=${held}`])

      await upload(item.id, unread)
      await upload(item.id, latest)
      await screen(item.id, 'clean')
      expect(await verdicts(item.id)).toEqual([
        `1:superseded=${first}`,
        `2:superseded=${held}`,
        '3:superseded=-',
        `4:published=${latest}`,
      ])

      expect(await readableByAMember(item.id)).toEqual([1, 2, 4])
    })

    it('is cleared when a later verdict holds the same bytes', async () => {
      const item = await insert({ scope: 'project', status: 'uploaded', outcome: null, authoredBy: 'user', createdBy: OTHER, screened: 'none' })
      const bytes = `sha256:again-${STAMP}`
      await upload(item.id, bytes)
      await screen(item.id, 'clean')
      await upload(item.id, bytes)
      await screen(item.id, 'quarantined')
      expect(await verdicts(item.id)).toEqual(['1:superseded=-', '2:published=-'])
    })
  })

  describe('the item read', () => {
    const pendingOf = (createdBy: string) =>
      rows.find(
        (row) =>
          row.scope === 'project' &&
          row.authoredBy === 'user' &&
          row.status === 'pending' &&
          row.screeningOutcome === null &&
          row.createdBy === createdBy
      )!

    it("is null for a member, the agent and the sharing probe; the uploader's and an internal read's otherwise", async () => {
      const held = pendingOf(OTHER)
      await expect(repo.findDocumentInOrg(held.id, ORG, memberReader(UPLOADER))).resolves.toBeNull()
      await expect(repo.findDocumentInOrg(held.id, ORG, SCREENED_ONLY)).resolves.toBeNull()
      await expect(inTenant(() => repo.findDocumentTenancy(held.id))).resolves.toBeNull()
      await expect(repo.findDocumentInOrg(held.id, ORG, memberReader(OTHER))).resolves.toMatchObject({ id: held.id })
      await expect(repo.findDocumentInOrg(held.id, ORG, internalRead('ingest'))).resolves.toMatchObject({ id: held.id })
    })

    it('is the row for everyone once it has passed', async () => {
      const passed = rows.find(
        (row) => row.scope === 'project' && row.authoredBy === 'user' && row.status === 'completed' && row.screeningOutcome === 'clean'
      )!
      await expect(repo.findDocumentInOrg(passed.id, ORG, SCREENED_ONLY)).resolves.toMatchObject({ id: passed.id })
      await expect(inTenant(() => repo.findDocumentTenancy(passed.id))).resolves.toMatchObject({ organizationId: ORG })
    })
  })

  describe('a quarantined row leaves quarantine through a release only', () => {
    let quarantinedId: string
    const statusOf = async (id: string): Promise<string> => {
      const found = await repo.findDocumentInOrg(id, ORG, internalRead('ingest'))
      return found?.status ?? 'gone'
    }

    beforeAll(async () => {
      quarantinedId = (
        await insert({ scope: 'project', status: 'quarantined', outcome: 'quarantined', authoredBy: 'user', createdBy: OTHER })
      ).id
    })

    it('is not moved by the file service reading it again or passing it', async () => {
      const file = await declare(quarantinedId)
      await expect(told(quarantinedId, file, { state: 'queued' })).resolves.toBe(false)
      await expect(told(quarantinedId, file, { state: 'reading' })).resolves.toBe(false)
      await expect(told(quarantinedId, file, passed())).resolves.toBe(false)
      expect(await statusOf(quarantinedId)).toBe('quarantined')
    })

    it('is not moved by a local conversion or a failure either', async () => {
      await repo.markDocumentProcessing(quarantinedId, ORG)
      await failing.markDocumentIngestFailed(quarantinedId, ORG, 'crashed', 'declaration')
      expect(await statusOf(quarantinedId)).toBe('quarantined')
    })

    it('refuses any other write that tries, at the database (migration 0122)', async () => {
      const refusal = { cause: { code: 'GQH01', message: expect.stringMatching(/takes it out of quarantine/) } }
      await expect(
        inTenant(() => db.execute(sql`UPDATE documents SET status = 'pending' WHERE id = ${quarantinedId}::uuid`))
      ).rejects.toMatchObject(refusal)
      await expect(
        inTenant(() =>
          db.execute(sql`
            UPDATE documents
            SET status = 'uploaded', screening_outcome = 'released', screening_released_hash = 'sha256:other',
                screening_released_by = ${UPLOADER}, screening_released_at = now()
            WHERE id = ${quarantinedId}::uuid
          `)
        )
      ).rejects.toMatchObject(refusal)
      expect(await statusOf(quarantinedId)).toBe('quarantined')
    })

    it('lets a reviewer release the bytes they saw', async () => {
      const row = await repo.findDocumentInOrg(quarantinedId, ORG, internalRead('quarantine-review'))
      const released = await repo.markScreeningReleased(quarantinedId, ORG, {
        contentHash: row!.contentHash!,
        releasedBy: UPLOADER,
        releasedAt: new Date(),
      })
      expect(released).toBe(true)
      expect(await statusOf(quarantinedId)).toBe('uploaded')
      await expect(told(quarantinedId, await declare(quarantinedId), { state: 'queued' })).resolves.toBe(true)
      expect(await statusOf(quarantinedId)).toBe('pending')
    })

    it('sends a held file that is not quarantined back to uploaded for a re-screen', async () => {
      const failed = await insert({ scope: 'project', status: 'failed', outcome: null, authoredBy: 'user', createdBy: OTHER })
      await expect(repo.markForRescreening(failed.id, ORG, failed.contentHash!)).resolves.toBe(true)
      expect(await statusOf(failed.id)).toBe('uploaded')
    })

    describe('a re-screen of a quarantined file (migration 0225)', () => {
      const visibleTo = async (id: string, reader: DocumentReader): Promise<boolean> =>
        (await repo.findDocumentInOrg(id, ORG, reader)) !== null
      const expectHeld = async (id: string, at: string): Promise<void> => {
        expect(await statusOf(id), at).toBe(at)
        expect(await visibleTo(id, memberReader(UPLOADER)), `${at}: colleague`).toBe(false)
        expect(await visibleTo(id, SCREENED_ONLY), `${at}: model`).toBe(false)
        expect(await visibleTo(id, memberReader(OTHER)), `${at}: uploader`).toBe(true)
        expect(await visibleTo(id, REVIEWER_READER), `${at}: reviewer`).toBe(true)
      }
      const quarantined = (outcome: (typeof OUTCOMES)[number] = 'quarantined') =>
        insert({ scope: 'project', status: 'quarantined', outcome, authoredBy: 'user', createdBy: OTHER })

      it('re-screens a quarantined file', async () => {
        const held = await quarantined()
        await expect(repo.markForRescreening(held.id, ORG, held.contentHash!)).resolves.toBe(true)
        expect(await statusOf(held.id)).toBe('uploaded')
      })

      it('keeps the file from a colleague at every step until the new screening passes', async () => {
        const held = await quarantined()
        await expectHeld(held.id, 'quarantined')
        await repo.markForRescreening(held.id, ORG, held.contentHash!)
        await expectHeld(held.id, 'uploaded')
        const file = await declare(held.id)
        await expect(told(held.id, file, { state: 'queued' })).resolves.toBe(true)
        await expectHeld(held.id, 'pending')
        await expect(told(held.id, file, passed())).resolves.toBe(true)
        expect(await visibleTo(held.id, memberReader(UPLOADER))).toBe(true)
        expect(await visibleTo(held.id, SCREENED_ONLY)).toBe(true)
      })

      it('is held again by a second verdict of quarantine', async () => {
        const held = await quarantined()
        await repo.markForRescreening(held.id, ORG, held.contentHash!)
        await expect(told(held.id, await declare(held.id), heldBy())).resolves.toBe(true)
        await expectHeld(held.id, 'quarantined')
      })

      it('stays held when the new reading ends without a verdict (screening off, or a failure)', async () => {
        const notScreened = await quarantined()
        await repo.markForRescreening(notScreened.id, ORG, notScreened.contentHash!)
        await told(notScreened.id, await declare(notScreened.id), unscreened(), { ...SCREENED, screening: { check: 'off' } })
        await expectHeld(notScreened.id, 'completed')

        const failed = await quarantined()
        await repo.markForRescreening(failed.id, ORG, failed.contentHash!)
        await failing.markDocumentIngestFailed(failed.id, ORG, 'crashed', 'declaration')
        await expectHeld(failed.id, 'failed')
      })

      it.each(['clean', 'released', null] as const)(
        'holds a quarantined row whose outcome column says %s',
        async (outcome) => {
          const held = await quarantined(outcome)
          await expect(repo.markForRescreening(held.id, ORG, held.contentHash!)).resolves.toBe(true)
          await expectHeld(held.id, 'uploaded')
        },
      )

      it('is refused at the database when the write would lift the hold', async () => {
        const refusal = { cause: { code: 'GQH01' } }
        const attempt = (set: ReturnType<typeof sql>, id: string) =>
          inTenant(() => db.execute(sql`UPDATE documents SET status = 'uploaded', ${set} WHERE id = ${id}::uuid`))
        const passing = await quarantined('clean')
        await expect(attempt(sql`updated_at = now()`, passing.id)).rejects.toMatchObject(refusal)
        const held = await quarantined()
        await expect(attempt(sql`screening_outcome = 'clean'`, held.id)).rejects.toMatchObject(refusal)
        await expect(attempt(sql`screening_outcome = NULL`, held.id)).rejects.toMatchObject(refusal)
        await expect(attempt(sql`content_hash = 'sha256:swapped'`, held.id)).rejects.toMatchObject(refusal)
        await expect(attempt(sql`screened_hash = 'sha256:swapped'`, held.id)).rejects.toMatchObject(refusal)
        await expect(attempt(sql`screening_released_hash = content_hash`, held.id)).rejects.toMatchObject(refusal)
        expect(await statusOf(held.id)).toBe('quarantined')
        expect(await statusOf(passing.id)).toBe('quarantined')
      })
    })

    it('counts a read on the row when the declaration that starts it is stamped, and none for a placement', async () => {
      const uploaded = await insert({ scope: 'project', status: 'uploaded', outcome: null, authoredBy: 'user', createdBy: OTHER })
      const stamp = { documentId: uploaded.id, metadata: { [DECLARED_ROUND_KEY]: 0 } }

      await expect(ingestState.stampDeclarations(ORG, [{ ...stamp, reads: true }])).resolves.toEqual(new Map([[uploaded.id, 1]]))
      await expect(ingestState.stampDeclarations(ORG, [stamp])).resolves.toEqual(new Map())
      await expect(ingestState.stampDeclarations(ORG, [{ ...stamp, reads: true }])).resolves.toEqual(new Map([[uploaded.id, 2]]))
    })

    it('still moves a row that is not quarantined', async () => {
      const uploaded = await insert({ scope: 'project', status: 'uploaded', outcome: null, authoredBy: 'user', createdBy: OTHER })
      await expect(told(uploaded.id, await declare(uploaded.id), { state: 'queued' })).resolves.toBe(true)
      expect(await statusOf(uploaded.id)).toBe('pending')
    })
  })

  describe('an upload whose content is not checked yet', () => {
    it('is explained to the person who uploaded it, and does not exist for anybody else', async () => {
      const doc = await insert({ scope: 'project', status: 'pending', outcome: null, authoredBy: 'user', createdBy: OTHER })
      const name = { documentId: doc.id }
      await expect(repo.findReadableStoredFileById(doc.id, COLLECTION, ORG, { userId: OTHER })).resolves.toBeNull()
      await expect(repo.findUncheckedDocumentOf(OTHER, name, COLLECTION, ORG)).resolves.toEqual({ status: 'pending' })
      await expect(repo.findUncheckedDocumentOf('user_somebody_else', name, COLLECTION, ORG)).resolves.toBeNull()
    })
  })

  describe('the file of an archived document', () => {
    it('is found by nobody until the document is active again', async () => {
      const doc = await insert({ scope: 'project', status: 'completed', outcome: 'clean', authoredBy: 'user', createdBy: OTHER })
      const file = () => repo.findReadableStoredFileById(doc.id, COLLECTION, ORG)
      await expect(file()).resolves.toMatchObject({ id: doc.id })
      await inTenant(() => db.execute(sql`UPDATE documents SET lifecycle = 'archived' WHERE id = ${doc.id}::uuid`))
      await expect(file()).resolves.toBeNull()
      await inTenant(() => db.execute(sql`UPDATE documents SET lifecycle = 'active' WHERE id = ${doc.id}::uuid`))
      await expect(file()).resolves.toMatchObject({ id: doc.id })
    })
  })

  describe('the readers that used to forget', () => {
    let heldId: string
    let passedId: string

    beforeAll(async () => {
      heldId = (await insert({ scope: 'project', status: 'processing', outcome: null, authoredBy: 'user', createdBy: OTHER })).id
      passedId = (await insert({ scope: 'project', status: 'completed', outcome: 'clean', authoredBy: 'user', createdBy: OTHER })).id
      await inTenant(() =>
        db.execute(sql`
          INSERT INTO document_roles (organization_id, project_id, document_id, role, created_by)
          VALUES (${ORG}, ${projectId}::uuid, ${heldId}::uuid, 'development_plan', ${OTHER}),
                 (${ORG}, ${projectId}::uuid, ${passedId}::uuid, 'site_plan', ${OTHER})
        `)
      )
      await inTenant(() =>
        db.execute(sql`
          INSERT INTO bim_models (organization_id, project_id, document_id, status)
          VALUES (${ORG}, ${projectId}::uuid, ${heldId}::uuid, 'ready'),
                 (${ORG}, ${projectId}::uuid, ${passedId}::uuid, 'ready')
        `)
      )
      await inTenant(() =>
        db.execute(sql`
          INSERT INTO bim_check_confirmations (organization_id, project_id, rule_id, model_id, confirmed_by, note)
          SELECT ${ORG}, ${projectId}::uuid, 'oib4-held', m.id, ${OTHER}, 'Gutachten zum Entwurf'
            FROM bim_models m WHERE m.document_id = ${heldId}::uuid
          UNION ALL
          SELECT ${ORG}, ${projectId}::uuid, 'oib4-passed', m.id, ${OTHER}, NULL
            FROM bim_models m WHERE m.document_id = ${passedId}::uuid
        `)
      )
    })

    it("names a held revision's Prüfbuch confirmations only to who may see the revision", async () => {
      const bim = await import('@/lib/bim/repository')
      const rulesFor = async (reader: DocumentReader) =>
        (await bim.listBimCheckConfirmations(ORG, projectId, reader)).map((row) => row.ruleId).sort()
      expect(await rulesFor(memberReader(UPLOADER))).toEqual(['oib4-passed'])
      expect(await rulesFor(SCREENED_ONLY)).toEqual(['oib4-passed'])
      expect(await rulesFor(memberReader(OTHER))).toEqual(['oib4-held', 'oib4-passed'])
      expect(await rulesFor(REVIEWER_READER)).toEqual(['oib4-held', 'oib4-passed'])
    })

    it("names a held file's document role to its uploader and reviewers only, and to no prompt", async () => {
      const roles = await import('@/lib/document-roles/repository')
      const boundTo = async (documents: DocumentReader) =>
        (await inTenant(() => roles.listProjectDocumentRoles(projectId, { hiddenFolderIds: [], documents }))).map(
          (row) => row.documentId
        )
      expect(await boundTo(memberReader(UPLOADER))).toEqual([passedId])
      expect(await boundTo(SCREENED_ONLY)).toEqual([passedId])
      expect((await boundTo(memberReader(OTHER))).sort()).toEqual([heldId, passedId].sort())
      expect((await boundTo(REVIEWER_READER)).sort()).toEqual([heldId, passedId].sort())
      const bindable = (documents: DocumentReader) =>
        inTenant(() => roles.documentBelongsToProject(heldId, projectId, { hiddenFolderIds: [], documents }))
      await expect(bindable(memberReader(UPLOADER))).resolves.toBe(false)
      await expect(bindable(memberReader(OTHER))).resolves.toBe(true)
    })

    it("hands a held file's IFC model to its uploader and an internal read only", async () => {
      const bim = await import('@/lib/bim/repository')
      await expect(bim.findBimModelByDocument(heldId, ORG, memberReader(UPLOADER))).resolves.toBeNull()
      await expect(bim.findBimModelByDocument(heldId, ORG, SCREENED_ONLY)).resolves.toBeNull()
      await expect(bim.findBimModelByDocument(heldId, ORG, memberReader(OTHER))).resolves.toMatchObject({ documentId: heldId })
      const model = await bim.findBimModelByDocument(heldId, ORG, internalRead('reloaded'))
      await expect(bim.findBimModelById(model!.id, ORG, memberReader(UPLOADER))).resolves.toBeNull()
    })
  })
})
