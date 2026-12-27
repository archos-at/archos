/**
 * @vitest-environment node
 *
 * A document the agent filed takes the next version a person uploads, against a
 * REAL Postgres through the restricted runtime role:
 *
 *   bash scripts/rls-test-db.sh --only bff/documents/agent-document-next-version.integration.spec.ts
 *
 * Only the database can prove it: the name index covers the agent's documents,
 * so an upload that does not find the document there inserts a second row, which
 * the index refuses (409 `live_name_taken`) or, under the shown name, lets stand
 * beside the first.
 *
 * Who supplied the bytes decides whether they wait for screening, not who wrote
 * the row: a colleague sees the agent's bytes as written, and a person's only
 * once a verdict passed them. Nobody here is a quarantine reviewer, so the one
 * other person who opens a held document is the person who wrote its bytes.
 */

import { createHash, randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'
import { filesDocument, searchable } from '@/lib/files/files-document.fixtures'
import { DECLARED_FILE_KEY, DECLARED_HASH_KEY, DECLARED_ROUND_KEY } from '@/lib/files/state-mapping'
import { memberReader } from './document-reader'

const files = vi.hoisted(() => ({ upload: vi.fn(), forgetFile: vi.fn() }))
vi.mock('@/lib/files/client', async (original) => ({ ...(await original<typeof import('@/lib/files/client')>()), files }))
vi.mock('@/lib/files/declaration', () => ({ declareDocuments: vi.fn(async () => []) }))
vi.mock('@/lib/authz/projects', () => ({
  requireProjectAccess: vi.fn(async (_session: unknown, _projectId: string, permission: string | readonly string[]) => {
    if (permission === 'project:manage') throw new Error('nobody here reviews held uploads')
    return { role: 'project-editor', closed: false, readsBecauseClosed: false }
  }),
}))
vi.mock('@/lib/authz/folder-access', async () => (await import('@/test-utils/folder-access')).openFolderAccessModule())
vi.mock('@/lib/audit/service', () => ({ recordAuditEvent: vi.fn(async () => undefined), recordAuditEventOrThrow: vi.fn(async () => undefined) }))
vi.mock('@/lib/organizations/service', () => ({
  getOrgSettings: vi.fn(async () => ({ displayName: null, defaultLocale: 'de', settings: {} })),
  getOrganizationDisplayName: vi.fn(async () => 'Musterbüro ZT GmbH'),
}))
vi.mock('@/lib/sharing/directory', () => ({ loadOrganizationDirectory: vi.fn(async () => new Map()) }))
vi.mock('@/lib/storage/service', () => ({
  assertWithinStorageQuota: vi.fn(async () => undefined),
  getStorageQuotaBytes: vi.fn(async () => 1_000_000),
  STORAGE_QUOTA_EXCEEDED_MESSAGE: 'no storage space left',
}))
vi.mock('@/lib/storage/upload-limit', () => ({ assertFileSizeAllowed: vi.fn(async () => undefined) }))
vi.mock('@/lib/analytics/posthog-server', () => ({ captureServer: vi.fn() }))
vi.mock('./shelf-live', () => ({ publishShelfChanged: vi.fn() }))
vi.mock('./version-effects', () => ({ runEffects: vi.fn(async () => undefined) }))
vi.mock('./revision-title-block', () => ({
  keepCurrentTitleBlock: vi.fn(async () => undefined),
  olderTitleBlockOf: vi.fn(async () => null),
  currentTitleBlock: vi.fn(async (_session: unknown, doc: { publishedVersionId: string | null }, rows: readonly { id: string }[]) => ({
    row: rows.find((row) => row.id === doc.publishedVersionId) ?? null,
    reading: { code: null, issuedOn: null },
  })),
  stampedReading: () => ({ code: null, issuedOn: null }),
}))

const url = process.env.TEST_DATABASE_URL
const STAMP = Date.now()
const ORG = `org_agent_next_${STAMP}`
const USER = 'user_agent_next'
const COLLEAGUE = 'user_agent_next_colleague'
const EDITOR = 'user_agent_next_editor'
const REVIEWER = 'user_agent_next_reviewer'
const COLLECTION = `coll_agent_next_${STAMP}`
const REQUEST = new Request('http://localhost/api/documents')

const session = {
  userId: USER,
  organizationId: ORG,
  email: 'architektin@example.test',
  role: 'member',
  permissions: [],
  featureFlags: ['agent-authored-documents'],
} as unknown as AuthorizedSession
const as = (userId: string): AuthorizedSession => ({ ...session, userId })

describe.skipIf(!url)('a document the agent filed takes the next version a person uploads, against Postgres', () => {
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let agent: typeof import('./agent-document')
  let versions: typeof import('./version-creation')
  let sheet: typeof import('./sheet-revisions')
  let shelf: typeof import('./shelf-upload')
  let lifecycle: typeof import('./lifecycle')
  let stored: typeof import('./version-repository')
  let repo: typeof import('./repository')
  let ingestState: typeof import('./repository/ingest-state')
  let reconcile: typeof import('./repository/reconcile')
  let mapping: typeof import('@/lib/files/state-mapping')
  let access: typeof import('./access')
  let declaration: typeof import('@/lib/files/declaration')
  let writer: typeof import('./draft-writer')
  let refiling: typeof import('./agent-file-revision')
  let projectId: string
  let revision = 0

  const inTenant = <T>(run: () => Promise<T>): Promise<T> => withTenant({ organizationId: ORG, userId: USER }, run)
  const note = (name: string, text: string) => new File([text], name, { type: 'text/markdown' })

  const filedByTheAgent = (title: string, op: 'file' | 'create' = 'file') =>
    inTenant(async () => {
      const { documentId } = await agent.fileAgentDocumentDraft({
        op,
        session,
        projectId,
        ref: randomUUID(),
        title,
        content: `# ${title}\n\nDeckendurchbruch im Bad.`,
        folderId: null,
      })
      return documentId
    })

  const uploadAs = (name: string, text: string, onConflict: 'replace' | 'refuse' = 'replace') =>
    inTenant(() => shelf.uploadDocument(session, { projectId, folderId: null, file: note(name, text), onConflict }, REQUEST))

  const documentsShownAs = async (name: string) =>
    Array.from(
      await inTenant(() =>
        db.execute<{ id: string; filename: string; authored_by: string }>(
          sql`SELECT id, filename, authored_by FROM documents WHERE organization_id = ${ORG} AND coalesce(display_name, filename) = ${name}`,
        ),
      ),
    )

  const versionsOf = async (documentId: string) =>
    Array.from(
      await inTenant(() =>
        db.execute<{ version_number: number; state: string }>(
          sql`SELECT version_number, state FROM document_versions WHERE document_id = ${documentId}::uuid ORDER BY version_number`,
        ),
      ),
    ).map((row) => [Number(row.version_number), row.state])

  const sees = async (userId: string, documentId: string) =>
    (await inTenant(() => repo.findDocumentInOrg(documentId, ORG, memberReader(userId)))) !== null
  const colleagueSees = (documentId: string) => sees(COLLEAGUE, documentId)
  const opens = (userId: string, documentId: string) =>
    inTenant(() => access.getAccessibleDocument(as(userId), documentId)).then(
      () => true,
      (error: unknown) => (error instanceof Error && 'status' in error && error.status === 404 ? false : Promise.reject(error)),
    )
  const declaredAs = async (documentId: string) =>
    (await inTenant(() => declaration.readAgainPlans(ORG, [documentId]))).get(documentId)?.way

  const screenedClean = async (documentId: string) => {
    expect(await declaredAs(documentId), 'the file service reads only what is declared searchable').toBe('reads')
    const [row] = Array.from(
      await inTenant(() =>
        db.execute<{ file_id: string; content_hash: string | null }>(
          sql`SELECT file_id, content_hash FROM documents WHERE id = ${documentId}::uuid`,
        ),
      ),
    )
    await ingestState.stampDeclarations(ORG, [
      { documentId, metadata: { [DECLARED_FILE_KEY]: row.file_id, [DECLARED_ROUND_KEY]: 0, [DECLARED_HASH_KEY]: row.content_hash } },
    ])
    revision += 1
    const applied = await reconcile.applyFilesState(ORG, documentId, revision, (current) =>
      mapping.changeOf(
        current,
        filesDocument(documentId, searchable({ screened: 'clean' }), {
          file: String(row.file_id),
          reading: { priority: 'normal', facts: { filed_mail: false }, screening: { check: 'policy' } },
        }),
      ),
    )
    expect(applied).not.toBeNull()
  }

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    files.forgetFile.mockResolvedValue(undefined)
    files.upload.mockImplementation(async (_org: string, id: string, sent: { home: string; contentType: string; body: Blob | Uint8Array<ArrayBuffer> }) => {
      const bytes = new Uint8Array(await new Blob([sent.body]).arrayBuffer())
      const sha256 = createHash('sha256').update(bytes).digest('hex')
      return { id, home: sent.home, media: sent.contentType, size: bytes.byteLength, sha256, created: '2026-12-15T00:00:00Z' }
    })
    withTenant = (await import('@/lib/db/tenant-context')).withTenant
    db = (await import('@/lib/db')).getDb()
    agent = await import('./agent-document')
    versions = await import('./version-creation')
    sheet = await import('./sheet-revisions')
    shelf = await import('./shelf-upload')
    lifecycle = await import('./lifecycle')
    stored = await import('./version-repository')
    repo = await import('./repository')
    ingestState = await import('./repository/ingest-state')
    reconcile = await import('./repository/reconcile')
    mapping = await import('@/lib/files/state-mapping')
    access = await import('./access')
    declaration = await vi.importActual<typeof import('@/lib/files/declaration')>('@/lib/files/declaration')
    writer = await import('./draft-writer')
    refiling = await import('./agent-file-revision')

    const [project] = Array.from(
      await inTenant(() =>
        db.execute<{ id: string }>(sql`
          INSERT INTO projects (organization_id, name, created_by, collection_name)
          VALUES (${ORG}, 'Statik', ${USER}, ${COLLECTION})
          RETURNING id
        `),
      ),
    )
    projectId = project.id
  }, 60_000)

  afterAll(async () => {
    if (!db) return
    const { withPlatformAccess } = await import('@/lib/db/tenant-context')
    await withPlatformAccess('test teardown', async () => {
      await db.execute(sql`DELETE FROM documents WHERE organization_id = ${ORG}`)
      await db.execute(sql`DELETE FROM projects WHERE organization_id = ${ORG}`)
    })
    const { closeDb } = await import('@/lib/db')
    await closeDb()
  })

  it('takes a revision upload beside an open draft, and says the draft is now behind', async () => {
    const documentId = await filedByTheAgent('Protokoll-Statik.md')
    const draft = await inTenant(() => versions.forkDraftVersion(session, documentId))

    const uploaded = await inTenant(() => sheet.uploadNextRevision(session, documentId, note('korrigiert.md', '# Protokoll, korrigiert'), 'warn', REQUEST))

    expect(uploaded).toMatchObject({
      documentId,
      unchanged: false,
      revision: { number: 3, current: true },
      staleDraft: { versionId: draft.id, versionNumber: 2 },
    })
    expect(await versionsOf(documentId)).toEqual([[1, 'superseded'], [2, 'draft'], [3, 'published']])
    expect(await documentsShownAs('Protokoll-Statik.md')).toEqual([expect.objectContaining({ id: documentId, authored_by: 'agent' })])
  })

  it('takes a replace upload under the name it shows and under the name it is stored by, and leaves no second document', async () => {
    const documentId = await filedByTheAgent('Aktenvermerk.md')
    const [{ filename }] = await documentsShownAs('Aktenvermerk.md')
    expect(filename).toMatch(new RegExp(`^generated/${documentId}/`))

    expect(await uploadAs('Aktenvermerk.md', '# Zweite Fassung')).toMatchObject({ documentId })
    expect(await uploadAs(filename, '# Dritte Fassung')).toMatchObject({ documentId })

    expect(await versionsOf(documentId)).toEqual([[1, 'superseded'], [2, 'superseded'], [3, 'published']])
    expect(await documentsShownAs('Aktenvermerk.md')).toHaveLength(1)
  })

  it('asks before a same-named upload, as it does for a person’s document', async () => {
    const documentId = await filedByTheAgent('Besprechung.md')

    await expect(uploadAs('Besprechung.md', '# Anderer Text', 'refuse')).rejects.toMatchObject({
      status: 409,
      details: { reason: 'name_conflict', existingDocumentId: documentId, existingName: 'Besprechung.md', suggestedName: 'Besprechung 2.md' },
    })
    expect(await versionsOf(documentId)).toEqual([[1, 'published']])
  })

  it('leaves the person’s file the holder of its name when the agent files a document that shows the same one', async () => {
    const { documentId: persons } = await uploadAs('Notiz.md', '# Von der Person')
    const agents = await filedByTheAgent('Notiz.md')

    expect(await uploadAs('Notiz.md', '# Von der Person, neu')).toMatchObject({ documentId: persons })
    expect(await versionsOf(agents)).toEqual([[1, 'published']])

    await inTenant(() => sheet.uploadNextRevision(session, agents, note('egal.md', '# Für das Dokument des Agenten'), 'warn', REQUEST))
    expect(await versionsOf(agents)).toEqual([[1, 'superseded'], [2, 'published']])
    expect(await versionsOf(persons)).toEqual([[1, 'superseded'], [2, 'published']])
  })
  describe('screening follows who supplied the bytes, not who wrote the row', () => {
    it("shows a colleague the agent's filing and its own rewrite of its draft as written, before any reading", async () => {
      const filed = await filedByTheAgent('Baubeschreibung.md')
      expect(await colleagueSees(filed)).toBe(true)

      const drafted = await filedByTheAgent('Entwurf-Anrainer.md', 'create')
      const [draft] = await inTenant(() => stored.listDocumentVersions(drafted, ORG))
      await inTenant(() =>
        lifecycle.replaceVersionContent(session, drafted, draft.id, '# Entwurf, vom Agenten ergänzt', draft.contentHash, {
          actingHuman: false,
          supplier: 'agent',
        }),
      )
      expect(await colleagueSees(drafted)).toBe(true)
    })

    it("holds an outside client's write into the agent's draft from a colleague: it is a person's text, not the agent's", async () => {
      const documentId = await filedByTheAgent('Entwurf-Extern.md', 'create')
      const [draft] = await inTenant(() => stored.listDocumentVersions(documentId, ORG))
      await inTenant(() =>
        lifecycle.replaceVersionContent(as(EDITOR), documentId, draft.id, '# Über einen anderen Client geschrieben', draft.contentHash, {
          request: REQUEST,
          ...writer.draftWriteOf({ by: 'outside-agent' }),
        }),
      )

      expect(await colleagueSees(documentId)).toBe(false)
      expect(await sees(EDITOR, documentId)).toBe(true)
    })

    it("shows a colleague the agent's work a person's click files again, as the agent's first filing was", async () => {
      const documentId = await filedByTheAgent('Protokoll-Begehung.md')
      const revised = await inTenant(() =>
        refiling.reviseWithAgentWork(as(EDITOR), {
          documentId,
          projectId,
          work: { kind: 'markdown', content: '# Protokoll-Begehung\n\nZweite Fassung des Agenten.' },
          agentFiledOnly: true,
          options: { request: REQUEST },
        }),
      )

      expect(revised).toMatchObject({ unchanged: false, version: { state: 'published' } })
      expect(await colleagueSees(documentId)).toBe(true)
    })

    it("holds a person's revision upload onto the agent's document from a colleague until a verdict passes it", async () => {
      const documentId = await filedByTheAgent('Protokoll-Bauverhandlung.md')
      await inTenant(() => sheet.uploadNextRevision(as(EDITOR), documentId, note('fremd.md', '# Von der Person'), 'warn', REQUEST))

      expect(await colleagueSees(documentId)).toBe(false)
      expect(await sees(EDITOR, documentId)).toBe(true)

      await screenedClean(documentId)
      expect(await colleagueSees(documentId)).toBe(true)
    })

    it("holds a person's replace upload under the agent's name from a colleague until a verdict passes it", async () => {
      const documentId = await filedByTheAgent('Aktennotiz-Statik.md')
      expect(await uploadAs('Aktennotiz-Statik.md', '# Ersetzt von der Person')).toMatchObject({ documentId })

      expect(await colleagueSees(documentId)).toBe(false)
      await screenedClean(documentId)
      expect(await colleagueSees(documentId)).toBe(true)
    })

    it("lets the person who wrote into the agent's draft open it, holds it from a colleague, and reads it once they publish it", async () => {
      const documentId = await filedByTheAgent('Entwurf-Nachbar.md', 'create')
      const [draft] = await inTenant(() => stored.listDocumentVersions(documentId, ORG))
      const written = await inTenant(() =>
        lifecycle.replaceVersionContent(as(EDITOR), documentId, draft.id, '# Von der Person umgeschrieben', draft.contentHash, {
          request: REQUEST,
          ...writer.draftWriteOf({ by: 'person' }),
        }),
      )

      expect(await colleagueSees(documentId)).toBe(false)
      expect(await opens(COLLEAGUE, documentId)).toBe(false)
      expect(await opens(EDITOR, documentId)).toBe(true)
      expect(await declaredAs(documentId), 'a draft never reaches the file service').toBe('kept')
      await expect(
        inTenant(() => lifecycle.transitionDocumentVersion(as(EDITOR), documentId, written.id, 'submit', { reviewerUserIds: [REVIEWER] })),
      ).rejects.toMatchObject({ status: 409, details: { reason: 'held' } })

      await inTenant(() => lifecycle.transitionDocumentVersion(as(EDITOR), documentId, written.id, 'file', {}))
      expect(await colleagueSees(documentId)).toBe(false)
      await screenedClean(documentId)
      expect(await colleagueSees(documentId)).toBe(true)
    })
  })
})
