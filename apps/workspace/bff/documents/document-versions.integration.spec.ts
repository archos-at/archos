/**
 * @vitest-environment node
 *
 * The version table's concurrency claims, against a REAL Postgres.
 *
 * Every claim below is about what the database does when two requests arrive
 * at once — a per-document advisory lock, a UNIQUE constraint, a
 * compare-and-swap whose predicate carries the hash that was read, a
 * transaction rolled back by a thrown sentinel. A drizzle double agrees with whatever its fixture
 * says, so the unit specs pin the statements and this suite runs the races.
 * It runs under `task db:test:rls`, through the restricted runtime role:
 *
 *   TEST_DATABASE_URL=postgres://app_rw@host:port/app \
 *     npx vitest run bff/documents/document-versions.integration.spec.ts
 */

import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'


const url = process.env.TEST_DATABASE_URL
const ORG = `org_versions_${Date.now()}`
const USER = 'user_versions'

describe('the document-versions suite is not silently skipped in CI', () => {
  it('has a database to run against', () => {
    if (!process.env.RLS_SUITE_REQUIRED) return
    expect(
      url,
      'TEST_DATABASE_URL is unset while RLS_SUITE_REQUIRED is set, so the ' +
        'document-versions suite skipped and nothing raced the version table. ' +
        'Check `task db:test:rls`.',
    ).toBeTruthy()
  })
})

describe.skipIf(!url)('document versions under concurrency', () => {
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let repo: typeof import('./version-repository')
  let rows: typeof import('./repository/mutations')
  let conflicts: typeof import('./unique-conflicts')
  let projectId: string

  const inTenant = <T>(run: () => Promise<T>): Promise<T> =>
    withTenant({ organizationId: ORG, userId: USER }, run)

  let seq = 0
  async function seedDocument(fileSize = 1_000): Promise<{ id: string; fileId: string }> {
    seq += 1
    const fileId = randomUUID()
    const seeded = await inTenant(() =>
      db.execute<{ id: string }>(sql`
        INSERT INTO documents
          (organization_id, created_by, filename, file_id, collection_name, status,
           scope, project_id, file_size, content_hash)
        VALUES
          (${ORG}, ${USER}, ${`plan-${seq}.md`}, ${fileId}::uuid, 'coll_versions', 'completed',
           'project', ${projectId}::uuid, ${fileSize}, 'sha256:item')
        RETURNING id
      `),
    )
    return { id: String(Array.from(seeded)[0].id), fileId }
  }

  const baseVersion = (documentId: string, fileId: string, fileSize = 1_000) => ({
    organizationId: ORG,
    documentId,
    projectId,
    fileId,
    contentType: 'text/markdown',
    fileSize,
    contentHash: 'sha256:item',
    createdBy: USER,
  })

  const published = (documentId: string, fileId: string, fileSize = 1_000) => ({
    ...baseVersion(documentId, fileId, fileSize),
    state: 'published' as const,
    origin: 'upload' as const,
    publishedBy: USER,
    publishedAt: new Date(),
  })

  const versionsOf = (documentId: string) =>
    inTenant(async () =>
      Array.from(
        await db.execute<{ version_number: number; state: string; file_id: string }>(sql`
          SELECT version_number, state, file_id FROM document_versions
          WHERE document_id = ${documentId}::uuid ORDER BY version_number
        `),
      ),
    )

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    const context = await import('@/lib/db/tenant-context')
    withTenant = context.withTenant
    db = (await import('@/lib/db')).getDb()
    repo = await import('./version-repository')
    rows = await import('./repository/mutations')
    conflicts = await import('./unique-conflicts')

    const projects = await inTenant(() =>
      db.execute<{ id: string }>(sql`
        INSERT INTO projects (organization_id, name, created_by, collection_name)
        VALUES (${ORG}, 'Versionen', ${USER}, 'coll_versions')
        RETURNING id
      `),
    )
    projectId = String(Array.from(projects)[0].id)
  }, 60_000)

  afterAll(async () => {
    if (!db) return
    const { withPlatformAccess } = await import('@/lib/db/tenant-context')
    await withPlatformAccess('test teardown', async () => {
      await db.execute(sql`DELETE FROM documents WHERE organization_id = ${ORG}`)
      await db.execute(sql`DELETE FROM conversations WHERE organization_id = ${ORG}`)
      await db.execute(sql`DELETE FROM projects WHERE organization_id = ${ORG}`)
    })
    const { closeDb } = await import('@/lib/db')
    await closeDb()
  })

  it('gives two overlapping re-uploads consecutive numbers and one published row', async () => {
    const doc = await seedDocument()
    await inTenant(() => repo.insertPublishedVersion(published(doc.id, doc.fileId)))

    await Promise.all([
      inTenant(() => repo.insertPublishedVersion(published(doc.id, randomUUID()))),
      inTenant(() => repo.insertPublishedVersion(published(doc.id, randomUUID()))),
    ])

    const versions = await versionsOf(doc.id)
    expect(versions.map((row) => Number(row.version_number))).toEqual([1, 2, 3])
    expect(versions.filter((row) => row.state === 'published')).toHaveLength(1)
    expect(versions[2].state).toBe('published')
  })

  it('refuses a second row with the same number (migration 0092)', async () => {
    const doc = await seedDocument()
    await inTenant(() => repo.insertPublishedVersion(published(doc.id, doc.fileId)))
    const refusal = await inTenant(() =>
      db.execute(sql`
        INSERT INTO document_versions
          (organization_id, document_id, project_id, version_number, state, file_id, created_by)
        VALUES (${ORG}, ${doc.id}::uuid, ${projectId}::uuid, 1, 'superseded', ${randomUUID()}::uuid, ${USER})
      `),
    ).then(
      () => null,
      (error: unknown) => error,
    )
    const cause = (refusal as { cause?: { code?: string; constraint_name?: string } } | null)?.cause
    expect(cause?.code).toBe('23505')
    expect(cause?.constraint_name).toBe('document_versions_document_id_version_number_key')
    expect((refusal as { code?: unknown } | null)?.code).toBeUndefined()
  })

  it('answers the loser of a concurrent publish with null, never a thrown rollback', async () => {
    const doc = await seedDocument()
    await inTenant(() => repo.insertPublishedVersion(published(doc.id, doc.fileId)))
    const approved = await inTenant(() =>
      repo.insertDocumentVersion({
        ...baseVersion(doc.id, randomUUID()),
        state: 'draft',
        approvedBy: USER,
        approvedAt: new Date(),
      }),
    )
    const stamp = { state: 'published' as const, publishedBy: USER, publishedAt: new Date() }

    const outcomes = await Promise.all([
      inTenant(() => repo.promoteVersionToPublished(approved.id, doc.id, ORG, { state: 'draft', round: 'none' }, stamp)),
      inTenant(() => repo.promoteVersionToPublished(approved.id, doc.id, ORG, { state: 'draft', round: 'none' }, stamp)),
    ])

    expect(outcomes.filter((outcome) => outcome === null)).toHaveLength(1)
    const versions = await versionsOf(doc.id)
    expect(versions.map((row) => row.state)).toEqual(['superseded', 'published'])
  })

  const roundsOf = (versionId: string) =>
    inTenant(async () =>
      Array.from(
        await db.execute<{ outcome: string; requested_by: string; decided_by: string | null; comment: string | null }>(sql`
          SELECT outcome, requested_by, decided_by, comment FROM document_version_reviews
          WHERE version_id = ${versionId}::uuid ORDER BY created_at
        `),
      ),
    )

  it('opens a round on submit and decides it on the review, in the swap\'s transaction', async () => {
    const doc = await seedDocument()
    const draft = await inTenant(() =>
      repo.insertDocumentVersion({ ...baseVersion(doc.id, randomUUID()), state: 'draft' }),
    )
    const submit = { state: 'draft' as const, submittedBy: 'user_author', submittedByActor: 'agent' as const, submittedAt: new Date() }
    await inTenant(() =>
      repo.compareAndSwapVersionState(draft.id, ORG, { state: 'draft', round: 'none' }, submit, {
        kind: 'open',
        requestedBy: 'user_author',
        requestedByActor: 'agent',
        requestedInConversationId: null,
        reviewerUserIds: ['user_reviewer'],
      }),
    )
    expect(await roundsOf(draft.id)).toEqual([
      { outcome: 'requested', requested_by: 'user_author', decided_by: null, comment: null },
    ])

    const refuse = { state: 'draft' as const, reviewedBy: 'user_reviewer', reviewedAt: new Date(), reviewComment: 'Maße prüfen' }
    const decide = { kind: 'decide' as const, outcome: 'changes_requested' as const, decidedBy: 'user_reviewer', comment: 'Maße prüfen' }
    const outcomes = await Promise.all([
      inTenant(() => repo.compareAndSwapVersionState(draft.id, ORG, { state: 'draft', round: 'open' }, refuse, decide)),
      inTenant(() => repo.compareAndSwapVersionState(draft.id, ORG, { state: 'draft', round: 'open' }, refuse, decide)),
    ])

    expect(outcomes.filter((outcome) => outcome === null)).toHaveLength(1)
    expect(await roundsOf(draft.id)).toEqual([
      { outcome: 'changes_requested', requested_by: 'user_author', decided_by: 'user_reviewer', comment: 'Maße prüfen' },
    ])
  })

  it('refuses a refusal round without its comment', async () => {
    const doc = await seedDocument()
    const version = await inTenant(() =>
      repo.insertDocumentVersion({ ...baseVersion(doc.id, randomUUID()), state: 'draft' }),
    )
    const refusal = inTenant(() =>
      db.execute(sql`
        INSERT INTO document_version_reviews
          (organization_id, document_id, version_id, requested_by, requested_by_actor, requested_at,
           outcome, decided_by, decided_at)
        VALUES (${ORG}, ${doc.id}::uuid, ${version.id}::uuid, ${USER}, 'human', now(),
                'rejected', ${USER}, now())
      `),
    )
    await expect(refusal).rejects.toThrow()
  })

  it('publishes an upload without an approver, and refuses a draft published without one', async () => {
    const doc = await seedDocument()
    await inTenant(() => repo.insertPublishedVersion(published(doc.id, randomUUID())))
    expect(await versionsOf(doc.id)).toMatchObject([{ state: 'published' }])

    const other = await seedDocument()
    const unapproved = inTenant(() =>
      repo.insertPublishedVersion({ ...published(other.id, randomUUID()), origin: 'draft' }),
    ).then(
      () => null,
      (error: unknown) => error,
    )
    const cause = ((await unapproved) as { cause?: { code?: string; constraint_name?: string } } | null)?.cause
    expect(cause?.code).toBe('23514')
    expect(cause?.constraint_name).toBe('document_versions_published_is_approved')
  })

  it('publishes a person’s filing without an approver, first and when filed again over a draft', async () => {
    const doc = await seedDocument()
    await inTenant(() => repo.insertPublishedVersion({ ...published(doc.id, randomUUID()), origin: 'filing' }))
    const draft = await inTenant(() =>
      repo.insertDocumentVersion({ ...baseVersion(doc.id, randomUUID()), state: 'draft', origin: 'draft' }),
    )
    const stamp = { state: 'published' as const, origin: 'filing' as const, publishedBy: USER, publishedAt: new Date() }

    expect(await inTenant(() => repo.promoteVersionToPublished(draft.id, doc.id, ORG, { state: 'draft', round: 'none' }, stamp))).not.toBeNull()
    expect(await versionsOf(doc.id)).toMatchObject([{ state: 'superseded' }, { state: 'published' }])
  })

  it('promotes a draft only while the version it checked is still current, so a later upload is never superseded', async () => {
    const doc = await seedDocument()
    const v3 = await inTenant(() => repo.insertPublishedVersion(published(doc.id, randomUUID())))
    const draft = await inTenant(() =>
      repo.insertDocumentVersion({ ...baseVersion(doc.id, randomUUID()), state: 'draft', origin: 'draft', baseVersionId: v3.version.id }),
    )
    const stamp = { state: 'published' as const, origin: 'filing' as const, publishedBy: USER, publishedAt: new Date() }

    const stale = await inTenant(() =>
      repo.promoteVersionToPublished(draft.id, doc.id, ORG, { state: 'draft', round: 'none' }, stamp, undefined, randomUUID()),
    )

    expect(stale).toBeNull()
    expect((await versionsOf(doc.id)).map((row) => row.state)).toEqual(['published', 'draft'])
  })

  it('approves in one step: the promotion and the round decision land together, or neither does', async () => {
    const doc = await seedDocument()
    await inTenant(() => repo.insertPublishedVersion(published(doc.id, randomUUID())))
    const draft = await inTenant(() =>
      repo.insertDocumentVersion({ ...baseVersion(doc.id, randomUUID()), state: 'draft' }),
    )
    const submit = { state: 'draft' as const, submittedBy: 'user_author', submittedByActor: 'human' as const, submittedAt: new Date() }
    await inTenant(() =>
      repo.compareAndSwapVersionState(draft.id, ORG, { state: 'draft', round: 'none' }, submit, {
        kind: 'open',
        requestedBy: 'user_author',
        requestedByActor: 'human',
        requestedInConversationId: null,
        reviewerUserIds: [],
      }),
    )

    const now = new Date()
    const approve = {
      state: 'published' as const,
      reviewedBy: 'user_reviewer',
      reviewedAt: now,
      approvedBy: 'user_reviewer',
      approvedAt: now,
      publishedBy: 'user_reviewer',
      publishedAt: now,
    }
    const decide = { kind: 'decide' as const, outcome: 'approved' as const, decidedBy: 'user_reviewer', comment: null }
    const outcomes = await Promise.all([
      inTenant(() => repo.promoteVersionToPublished(draft.id, doc.id, ORG, { state: 'draft', round: 'open' }, approve, decide)),
      inTenant(() => repo.promoteVersionToPublished(draft.id, doc.id, ORG, { state: 'draft', round: 'open' }, approve, decide)),
    ])

    expect(outcomes.filter((outcome) => outcome === null)).toHaveLength(1)
    expect((await versionsOf(doc.id)).map((row) => row.state)).toEqual(['superseded', 'published'])
    expect(await roundsOf(draft.id)).toEqual([
      { outcome: 'approved', requested_by: 'user_author', decided_by: 'user_reviewer', comment: null },
    ])
  })

  it('lets exactly one of two writers holding the same If-Match win the content swap', async () => {
    const doc = await seedDocument()
    await inTenant(() => repo.insertPublishedVersion(published(doc.id, doc.fileId)))
    const draft = await inTenant(() =>
      repo.insertDocumentVersion({
        ...baseVersion(doc.id, randomUUID()),
        state: 'draft',
        contentHash: 'sha256:read',
      }),
    )
    const swap = (fileId: string) =>
      inTenant(() =>
        repo.swapVersionContent({
          versionId: draft.id,
          documentId: doc.id,
          organizationId: ORG,
          expected: { state: 'draft', fileId: draft.fileId, contentHash: 'sha256:read' },
          patch: {
            state: 'draft',
            fileId,
            contentType: 'text/markdown',
            fileSize: 10,
            contentHash: `sha256:${fileId}`,
          },
          mirrorsItem: false,
        }),
      )

    const outcomes = await Promise.all([swap(randomUUID()), swap(randomUUID())])

    const won = outcomes.filter((outcome) => outcome.ok)
    expect(won).toHaveLength(1)
    expect(outcomes.filter((outcome) => !outcome.ok)).toEqual([{ ok: false, reason: 'conflict' }])
    const versions = await versionsOf(doc.id)
    const winnerFile = won[0].ok ? won[0].version.fileId : ''
    expect(versions[1].file_id).toBe(winnerFile)
    expect(won[0].ok && won[0].previousFileUnnamed).toBe(true)
  })

  it('keeps the file a fresh fork shares with the published version named when the fork is first written', async () => {
    const doc = await seedDocument(1_000)
    const live = await inTenant(() => repo.insertPublishedVersion(published(doc.id, doc.fileId, 1_000)))
    const fork = await inTenant(() =>
      repo.insertDocumentVersion({ ...baseVersion(doc.id, doc.fileId, 1_000), state: 'draft' }),
    )
    const written = randomUUID()

    const swapped = await inTenant(() =>
      repo.swapVersionContent({
        versionId: fork.id,
        documentId: doc.id,
        organizationId: ORG,
        expected: { state: 'draft', fileId: doc.fileId, contentHash: 'sha256:item' },
        patch: { fileId: written, contentType: 'text/markdown', fileSize: 1_000, contentHash: 'sha256:fork' },
        mirrorsItem: false,
      }),
    )

    expect(swapped).toMatchObject({ ok: true, previousFileUnnamed: false })
    expect(live.version.fileId).toBe(doc.fileId)
    expect((await versionsOf(doc.id)).map((row) => row.file_id)).toEqual([doc.fileId, written])
  })

  it('reports the file a draft stops naming as unnamed once it is rewritten a second time', async () => {
    const doc = await seedDocument(1_000)
    await inTenant(() => repo.insertPublishedVersion(published(doc.id, doc.fileId, 1_000)))
    const first = randomUUID()
    const draft = await inTenant(() =>
      repo.insertDocumentVersion({ ...baseVersion(doc.id, first, 1_000), state: 'draft', contentHash: 'sha256:first' }),
    )

    const swapped = await inTenant(() =>
      repo.swapVersionContent({
        versionId: draft.id,
        documentId: doc.id,
        organizationId: ORG,
        expected: { state: 'draft', fileId: first, contentHash: 'sha256:first' },
        patch: { fileId: randomUUID(), contentType: 'text/markdown', fileSize: 20, contentHash: 'sha256:second' },
        mirrorsItem: false,
      }),
    )

    expect(swapped).toMatchObject({ ok: true, previousFileUnnamed: true })
  })

  it('names the new file on the document of a re-upload and leaves the replaced one to its version', async () => {
    const doc = await seedDocument(1_000)
    await inTenant(() => repo.insertPublishedVersion(published(doc.id, doc.fileId, 1_000)))
    const next = randomUUID()

    await inTenant(() =>
      rows.replaceDocumentFile(ORG, doc.id, {
        fileId: next,
        fileSize: 900,
        contentType: 'text/markdown',
        contentHash: 'sha256:v2',
        folderId: null,
        createdBy: USER,
      }),
    )

    const [row] = await inTenant(async () =>
      Array.from(
        await db.execute<{ file_id: string; file_size: string | number }>(sql`
          SELECT file_id, file_size FROM documents WHERE id = ${doc.id}::uuid
        `),
      ),
    )
    expect(row.file_id).toBe(next)
    expect(Number(row.file_size)).toBe(900)
    expect((await versionsOf(doc.id)).map((version) => version.file_id)).toEqual([doc.fileId])
  })

  const firstUpload = (filename: string, fileSize: number) => {
    const id = randomUUID()
    return {
      id,
      organizationId: ORG,
      projectId,
      createdBy: USER,
      filename,
      fileId: randomUUID(),
      collectionName: 'coll_versions',
      fileSize,
      contentType: 'application/pdf',
      contentHash: `sha256:${id}`,
      status: 'uploaded' as const,
    }
  }

  it('refuses the loser of two concurrent first uploads as a typed 409, and keeps one row', async () => {
    seq += 1
    const filename = `race-${seq}.pdf`
    const a = firstUpload(filename, 300)
    const b = firstUpload(filename, 300)

    const outcomes = await Promise.allSettled([
      inTenant(() => rows.insertDocument(a)),
      inTenant(() => rows.insertDocument(b)),
    ])

    expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1)
    const lost = outcomes.find((outcome) => outcome.status === 'rejected')
    const reason = lost?.status === 'rejected' ? lost.reason : null
    expect(reason).toBeInstanceOf(conflicts.LiveFilenameTakenError)
    expect(reason).toMatchObject({ status: 409 })

    const kept = await inTenant(async () =>
      Array.from(
        await db.execute<{ id: string }>(sql`
          SELECT id FROM documents WHERE organization_id = ${ORG} AND filename = ${filename}
        `),
      ),
    )
    expect(kept).toHaveLength(1)
  })

  it('records the loser, retried as a re-upload, as the next version, each naming its own file', async () => {
    seq += 1
    const filename = `race-${seq}.pdf`
    const winner = firstUpload(filename, 300)
    const loser = firstUpload(filename, 200)

    await inTenant(() => rows.insertDocument(winner))
    await expect(inTenant(() => rows.insertDocument(loser))).rejects.toBeInstanceOf(conflicts.LiveFilenameTakenError)

    await inTenant(() =>
      rows.replaceDocumentFile(ORG, winner.id, {
        fileId: loser.fileId,
        fileSize: 200,
        contentType: 'application/pdf',
        contentHash: loser.contentHash,
        folderId: null,
        createdBy: USER,
      }),
    )
    await Promise.all([
      inTenant(() =>
        repo.insertPublishedVersion({
          ...published(winner.id, winner.fileId, 300),
          contentHash: winner.contentHash,
        }),
      ),
      inTenant(() =>
        repo.insertPublishedVersion({
          ...published(winner.id, loser.fileId, 200),
          contentHash: loser.contentHash,
        }),
      ),
    ])

    const versions = await versionsOf(winner.id)
    expect(versions.map((row) => Number(row.version_number))).toEqual([1, 2])
    expect(versions.filter((row) => row.state === 'published')).toHaveLength(1)
    expect(new Set(versions.map((row) => row.file_id))).toEqual(new Set([winner.fileId, loser.fileId]))
  })

  it('refuses the loser of two concurrent forks as a typed 409, leaving one open draft', async () => {
    const doc = await seedDocument()
    await inTenant(() => repo.insertPublishedVersion(published(doc.id, doc.fileId)))
    const fork = () =>
      inTenant(() => repo.insertDocumentVersion({ ...baseVersion(doc.id, doc.fileId), state: 'draft' }))

    const outcomes = await Promise.allSettled([fork(), fork()])

    expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1)
    const lost = outcomes.find((outcome) => outcome.status === 'rejected')
    const reason = lost?.status === 'rejected' ? lost.reason : null
    expect(reason).toBeInstanceOf(conflicts.OpenVersionExistsError)
    expect(reason).toMatchObject({ status: 409, documentId: doc.id })
    const versions = await versionsOf(doc.id)
    expect(versions.filter((row) => row.state === 'draft')).toHaveLength(1)
  })

  it('leaves a 23505 on any other document_versions constraint unmapped', async () => {
    const doc = await seedDocument()
    await inTenant(() => repo.insertPublishedVersion(published(doc.id, doc.fileId)))
    const refusal = await inTenant(() =>
      repo.insertDocumentVersion(published(doc.id, randomUUID())),
    ).then(
      () => null,
      (error: unknown) => error,
    )
    expect(refusal).not.toBeInstanceOf(conflicts.OpenVersionExistsError)
    const { isUniqueViolation } = await import('@/lib/db/errors')
    expect(isUniqueViolation(refusal, 'uniq_document_versions_published_per_document')).toBe(true)
  })

  it('reports a re-upload whose document was deleted after the probe, and changes nothing', async () => {
    const doc = await seedDocument(1_000)
    await inTenant(() => repo.insertPublishedVersion(published(doc.id, doc.fileId, 1_000)))
    await inTenant(() => db.execute(sql`DELETE FROM documents WHERE id = ${doc.id}::uuid`))

    const replaced = inTenant(() =>
      rows.replaceDocumentFile(ORG, doc.id, {
        fileId: randomUUID(),
        fileSize: 400,
        contentType: 'text/markdown',
        contentHash: 'sha256:v2',
        folderId: null,
        createdBy: USER,
      }),
    )

    await expect(replaced).rejects.toBeInstanceOf(conflicts.ReplacedDocumentGoneError)
    expect(await versionsOf(doc.id)).toEqual([])
  })

  async function seedOfficeShelfDocument(): Promise<{ id: string; fileId: string }> {
    seq += 1
    const fileId = randomUUID()
    const seeded = await inTenant(() =>
      db.execute<{ id: string }>(sql`
        INSERT INTO documents
          (organization_id, created_by, filename, file_id, collection_name, status, scope, project_id)
        VALUES
          (${ORG}, ${USER}, ${`norm-${seq}.pdf`}, ${fileId}::uuid, ${`archiv_${ORG}`}, 'uploaded', 'office_shelf', NULL)
        RETURNING id
      `),
    )
    return { id: String(Array.from(seeded)[0].id), fileId }
  }

  it('takes an Archiv document’s versions with it when it is deleted (migration 0094)', async () => {
    const doc = await seedOfficeShelfDocument()
    await inTenant(() =>
      repo.insertPublishedVersion({ ...published(doc.id, doc.fileId), projectId: null }),
    )
    expect(await versionsOf(doc.id)).toHaveLength(1)

    await inTenant(() => db.execute(sql`DELETE FROM documents WHERE id = ${doc.id}::uuid`))

    expect(await versionsOf(doc.id)).toEqual([])
  })

  it.each([
    ['a project document', false],
    ['an Archiv document', true],
  ])('refuses a version for %s deleted first, as DocumentDeletedError', async (_label, officeShelf) => {
    const doc = officeShelf ? await seedOfficeShelfDocument() : await seedDocument()
    await inTenant(() => db.execute(sql`DELETE FROM documents WHERE id = ${doc.id}::uuid`))

    const recorded = inTenant(() =>
      repo.insertPublishedVersion({
        ...published(doc.id, randomUUID()),
        projectId: officeShelf ? null : projectId,
      }),
    )

    await expect(recorded).rejects.toBeInstanceOf(conflicts.DocumentDeletedError)
    await expect(recorded).rejects.toMatchObject({ status: 409, documentId: doc.id })
    expect(await versionsOf(doc.id)).toEqual([])
  })

  describe('session attachments', () => {
    let conversationId: string

    beforeAll(async () => {
      conversationId = `s_${randomUUID().replace(/-/g, '_')}`
      await inTenant(() =>
        db.execute(sql`
          INSERT INTO conversations (id, organization_id, created_by)
          VALUES (${conversationId}, ${ORG}, ${USER})
        `),
      )
    })

    const sessionUpload = (filename: string, fileSize: number) => {
      const id = randomUUID()
      return {
        id,
        organizationId: ORG,
        projectId: null,
        scope: 'session' as const,
        conversationId,
        createdBy: USER,
        filename,
        fileId: randomUUID(),
        collectionName: conversationId,
        fileSize,
        contentType: 'application/pdf',
        contentHash: `sha256:${id}`,
        status: 'uploaded' as const,
      }
    }

    it('refuses the loser of two simultaneous first attachments of one name as a typed 409', async () => {
      seq += 1
      const filename = `chat-race-${seq}.pdf`

      const outcomes = await Promise.allSettled([
        inTenant(() => rows.insertDocument(sessionUpload(filename, 300))),
        inTenant(() => rows.insertDocument(sessionUpload(filename, 300))),
      ])

      expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1)
      const lost = outcomes.find((outcome) => outcome.status === 'rejected')
      expect(lost?.status === 'rejected' ? lost.reason : null).toBeInstanceOf(conflicts.LiveFilenameTakenError)
      const kept = await inTenant(async () =>
        Array.from(
          await db.execute<{ id: string }>(sql`
            SELECT id FROM documents
            WHERE organization_id = ${ORG} AND conversation_id = ${conversationId} AND filename = ${filename}
          `),
        ),
      )
      expect(kept).toHaveLength(1)
    })

    it('records the retried loser as the next version of the winner, naming its own file', async () => {
      seq += 1
      const filename = `chat-race-${seq}.pdf`
      const winner = sessionUpload(filename, 300)
      const loser = sessionUpload(filename, 200)
      await inTenant(() => rows.insertDocument(winner))
      await expect(inTenant(() => rows.insertDocument(loser))).rejects.toBeInstanceOf(conflicts.LiveFilenameTakenError)

      await inTenant(() =>
        rows.replaceDocumentFile(ORG, winner.id, {
          fileId: loser.fileId,
          fileSize: 200,
          contentType: 'application/pdf',
          contentHash: loser.contentHash,
          folderId: null,
          createdBy: USER,
        }),
      )
      const sessionVersion = (fileId: string, fileSize: number, contentHash: string) => ({
        ...published(winner.id, fileId, fileSize),
        projectId: null,
        contentHash,
      })
      await Promise.all([
        inTenant(() => repo.insertPublishedVersion(sessionVersion(winner.fileId, 300, winner.contentHash))),
        inTenant(() => repo.insertPublishedVersion(sessionVersion(loser.fileId, 200, loser.contentHash))),
      ])

      const versions = await versionsOf(winner.id)
      expect(versions.map((row) => Number(row.version_number))).toEqual([1, 2])
      expect(new Set(versions.map((row) => row.file_id))).toEqual(new Set([winner.fileId, loser.fileId]))
    })

    it('reports a re-attachment whose attachment was deleted after the probe', async () => {
      seq += 1
      const doc = sessionUpload(`chat-gone-${seq}.pdf`, 100)
      await inTenant(() => rows.insertDocument(doc))
      await inTenant(() => db.execute(sql`DELETE FROM documents WHERE id = ${doc.id}::uuid`))

      await expect(
        inTenant(() =>
          rows.replaceDocumentFile(ORG, doc.id, {
            fileId: randomUUID(),
            fileSize: 100,
            contentType: 'application/pdf',
            contentHash: 'sha256:v2',
            folderId: null,
            createdBy: USER,
          }),
        ),
      ).rejects.toBeInstanceOf(conflicts.ReplacedDocumentGoneError)
    })
  })
})
