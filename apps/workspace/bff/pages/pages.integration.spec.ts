/**
 * @vitest-environment node
 *
 * A page from the first keystroke to the current version, against a REAL
 * Postgres through the restricted runtime role:
 *
 *   bash scripts/rls-test-db.sh --only bff/pages/pages.integration.spec.ts
 */

import { createHash, randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { DraftWriter } from '@/lib/documents/draft-writer'
import { UPLOAD_KEY_HEADER } from '@/lib/documents/upload-key'
import { FETCHED_PAGE } from './fetched-page.fixtures'
import type { EditPageRequest } from './page-wire'

const mocks = vi.hoisted(() => ({
  files: { upload: vi.fn(), copy: vi.fn(), forgetFile: vi.fn(), bytes: vi.fn(), pdf: vi.fn(), picture: vi.fn(), pages: vi.fn(), page: vi.fn(), pageWords: vi.fn(async () => null) },
  declareDocuments: vi.fn(async (..._args: unknown[]) => []),
  publishToDocumentRoom: vi.fn(async (..._args: unknown[]) => undefined),
  writer: { by: 'person' } as DraftWriter,
  captureServer: vi.fn(),
}))
vi.mock('@/lib/analytics/posthog-server', () => ({ captureServer: mocks.captureServer }))
vi.mock('@/lib/files/client', async (original) => ({ ...(await original<typeof import('@/lib/files/client')>()), files: mocks.files }))
vi.mock('@/lib/knowledge/released-corpus', () => ({ releasedCorpusFiles: vi.fn(async () => []) }))
vi.mock('@/lib/files/declaration', () => ({ declareDocuments: mocks.declareDocuments }))
vi.mock('@/lib/realtime/document-channel', () => ({ publishToDocumentRoom: mocks.publishToDocumentRoom }))
vi.mock('@/lib/documents/draft-writer', async (original) => ({
  ...(await original<typeof import('@/lib/documents/draft-writer')>()),
  draftWriter: vi.fn(async () => mocks.writer),
}))
vi.mock('@/lib/conversations/restricted-egress', async (original) => ({
  ...(await original<typeof import('@/lib/conversations/restricted-egress')>()),
  requireMayFileFrom: vi.fn(async () => undefined),
}))
vi.mock('@/lib/authz/projects', () => ({
  requireProjectAccess: vi.fn(async (session: { userId: string }, _projectId: string, permission: string | readonly string[]) => {
    const { NotFoundError } = await import('@/lib/api/errors')
    const asked = [permission].flat()
    if (asked.includes('project:manage')) throw new NotFoundError()
    if (session.userId.endsWith('viewer') && !asked.includes('project:view')) throw new NotFoundError()
    return { role: 'project-editor', closed: false, readsBecauseClosed: false }
  }),
}))
vi.mock('@/lib/authz/project-membership', async (original) => ({
  ...(await original<typeof import('@/lib/authz/project-membership')>()),
  userHoldsProjectPermission: vi.fn(async (_session: unknown, _projectId: string, userId: string) => userId === 'user_bert'),
}))
vi.mock('@/lib/authz/folder-access', async () => (await import('@/test-utils/folder-access')).openFolderAccessModule())
vi.mock('@/lib/audit/service', () => ({ recordAuditEvent: vi.fn(async () => undefined), recordAuditEventOrThrow: vi.fn(async () => undefined) }))
vi.mock('@/lib/organizations/service', () => ({
  getOrgSettings: vi.fn(async () => ({ displayName: null, defaultLocale: 'de', settings: {} })),
  getOrganizationDisplayName: vi.fn(async () => 'Musterbüro ZT GmbH'),
}))
vi.mock('@/lib/sharing/directory', () => ({
  loadOrganizationDirectory: vi.fn(async () => new Map()),
  resolvePeople: vi.fn(async (_org: string, ids: string[]) => new Map(ids.map((id) => [id, { userId: id, name: `Name von ${id}`, email: null }]))),
}))
vi.mock('@/lib/storage/service', () => ({
  assertWithinStorageQuota: vi.fn(async () => undefined),
  getStorageQuotaBytes: vi.fn(async () => 1_000_000),
  STORAGE_QUOTA_EXCEEDED_MESSAGE: 'no storage space left',
}))
vi.mock('@/lib/storage/upload-limit', () => ({ assertFileSizeAllowed: vi.fn(async () => undefined) }))
vi.mock('@/i18n/server', async () => {
  const { translatorFor } = await import('@/i18n/namespace')
  return { getLocale: vi.fn(async () => 'de'), getTranslations: vi.fn(async (namespace: Parameters<typeof translatorFor>[0]) => translatorFor(namespace, 'de')) }
})
vi.mock('@/lib/documents/shelf-live', () => ({ publishShelfChanged: vi.fn() }))
vi.mock('@/lib/events/bus', () => ({ publishToUser: vi.fn(async () => undefined), publishToUsers: vi.fn(async () => undefined) }))

const url = process.env.TEST_DATABASE_URL
const STAMP = Date.now()
const ORG = `org_pages_${STAMP}`
const OTHER_ORG = `org_pages_other_${STAMP}`
const ANNA = 'user_anna'
const BERT = 'user_bert'
const VIEWER = 'user_viewer'
const REQUEST = new Request('http://localhost/api/pages')

const session = (userId: string, organizationId = ORG) =>
  ({ userId, organizationId, email: `${userId}@example.test`, name: userId, role: 'member', permissions: [], featureFlags: [] }) as unknown as AuthorizedSession
const anna = session(ANNA)
const bert = session(BERT)

const PERSON: DraftWriter = { by: 'person' }
const OUTSIDE_AGENT: DraftWriter = { by: 'outside-agent' }

describe.skipIf(!url)('a page, against Postgres', () => {
  const stored = new Map<string, Uint8Array>()
  let meanwhile: (() => Promise<unknown>) | null = null
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let withPlatformAccess: typeof import('@/lib/db/tenant-context').withPlatformAccess
  let service: typeof import('./service')
  let settle: typeof import('./settle')
  let undoing: typeof import('./undo-agent-edit')
  let annotations: typeof import('@/lib/annotations/repository')
  let projectId: string

  const as = <T>(who: AuthorizedSession, run: () => Promise<T>): Promise<T> =>
    withTenant({ organizationId: who.organizationId, userId: who.userId }, run)
  const byTheAgent = async <T>(run: () => Promise<T>): Promise<T> => {
    mocks.writer = OUTSIDE_AGENT
    try {
      return await run()
    } finally {
      mocks.writer = PERSON
    }
  }

  const create = (title: string, more: { parentId?: string; markdown?: string; screeningRelease?: 'name' } = {}, who = anna) =>
    as(who, async () => (await service.createPage(who, { kind: 'project', projectId }, { title, ...more }, REQUEST)).page)
  const read = (id: string, who = anna) => as(who, () => service.readWikiPage(who, id))
  const save = async (id: string, markdown: string, who = anna, ifMatch?: string) => {
    const match = ifMatch ?? (await read(id, who)).contentHash
    return as(who, () => service.savePage(who, id, { markdown, ifMatch: match }))
  }
  const edit = (id: string, change: EditPageRequest) => byTheAgent(() => as(anna, async () => (await service.editPage(anna, id, change)).saved))
  const undo = async (id: string, who = anna) => {
    const { contentHash } = await read(id, who)
    return as(who, () => undoing.decidePageEdit(who, id, { act: 'undo', ifMatch: contentHash }, REQUEST))
  }
  const bringBack = async (id: string, versionId: string, who = anna) => {
    const { contentHash } = await read(id, who)
    return as(who, () => undoing.decidePageEdit(who, id, { act: 'bring_back', versionId, ifMatch: contentHash }, REQUEST))
  }
  const append = (id: string, text: string) => edit(id, { insert: [{ markdown: text, position: 'end' }] })
  const later = (minutes = 5) => new Date(Date.now() + minutes * 60_000)
  const settleAt = (when: Date) => withPlatformAccess('page settling', () => settle.settleQuietPages(when))

  const copiedAmongFiles = async (id: string, place: { name?: string; choice?: 'replace'; replaces?: string } = {}): Promise<string> => {
    const { runCopyItemsSlice } = await import('@/lib/projects/document-copy-runs/job')
    const { documentCopyRuns } = await import('@/lib/db/schema/document-copy-runs')
    const items = [{ id, name: `Kopie ${randomUUID()}.md`, ...place }]
    const [{ runId }] = await as(anna, () =>
      db.insert(documentCopyRuns).values({ organizationId: ORG, scope: 'project', projectId, requestedBy: ANNA, status: 'copying', items }).returning({ runId: documentCopyRuns.id }),
    )
    await as(anna, () => runCopyItemsSlice(anna, { runId, requester: { userId: ANNA, email: anna.email } }))
    const [{ copied, refusals }] = await as(anna, () => db.select().from(documentCopyRuns).where(sql`id = ${runId}::uuid`))
    expect(refusals).toEqual([])
    return copied[0].copyId
  }

  const versions = async (id: string) =>
    Array.from(
      await as(anna, () =>
        db.execute<{ version_number: number; state: string; created_by_actor: string; published_by: string | null }>(
          sql`SELECT version_number, state, created_by_actor, published_by FROM document_versions WHERE document_id = ${id}::uuid ORDER BY version_number`,
        ),
      ),
    ).map((row) => `${row.version_number} ${row.state} ${row.created_by_actor}`)
  const currentText = async (id: string) => {
    const [row] = Array.from(await as(anna, () => db.execute<{ file_id: string }>(sql`SELECT file_id FROM documents WHERE id = ${id}::uuid`)))
    return new TextDecoder().decode(stored.get(row.file_id))
  }

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    mocks.files.forgetFile.mockImplementation(async (_org: string, id: string) => void stored.delete(id))
    const { FilesRefusal } = await import('@/lib/files/refusal')
    const bytesOf = async (id: string) => {
      const happens = meanwhile
      meanwhile = null
      await happens?.()
      const bytes = stored.get(id)
      if (!bytes) throw new FilesRefusal('bytes', 404, { error: 'no_such_file', message: `no file ${id}` })
      return bytes
    }
    mocks.files.bytes.mockImplementation(async (_org: string, id: string) => new Response(new Uint8Array(await bytesOf(id))))
    const onePage = async (id: string) => ({ number: 1, text: new TextDecoder().decode(await bytesOf(id)), width: 1, height: 1 })
    mocks.files.page.mockImplementation(async (_org: string, id: string) => onePage(id))
    mocks.files.pages.mockImplementation(async (_org: string, id: string) => [await onePage(id)])
    mocks.files.copy.mockImplementation(async (_org: string, id: string, { from, home }: { from: string; home: string }) => {
      const bytes = await bytesOf(from)
      stored.set(id, bytes)
      return { id, home, media: 'text/markdown', size: bytes.byteLength, sha256: createHash('sha256').update(bytes).digest('hex'), created: '2026-12-15T00:00:00Z' }
    })
    mocks.files.upload.mockImplementation(async (_org: string, id: string, sent: { home: string; contentType: string; body: Blob | Uint8Array<ArrayBuffer> }) => {
      const bytes = new Uint8Array(await new Blob([sent.body]).arrayBuffer())
      stored.set(id, bytes)
      return { id, home: sent.home, media: sent.contentType, size: bytes.byteLength, sha256: createHash('sha256').update(bytes).digest('hex'), created: '2026-12-15T00:00:00Z' }
    })
    ;({ withTenant, withPlatformAccess } = await import('@/lib/db/tenant-context'))
    db = (await import('@/lib/db')).getDb()
    service = await import('./service')
    settle = await import('./settle')
    undoing = await import('./undo-agent-edit')
    annotations = await import('@/lib/annotations/repository')
    const [project] = Array.from(
      await as(anna, () =>
        db.execute<{ id: string }>(
          sql`INSERT INTO projects (organization_id, name, created_by, collection_name) VALUES (${ORG}, 'Schule Bregenz', ${ANNA}, ${`coll_${STAMP}`}) RETURNING id`,
        ),
      ),
    )
    projectId = project.id
  }, 60_000)

  beforeEach(() => {
    meanwhile = null
    mocks.writer = PERSON
    mocks.declareDocuments.mockClear()
    mocks.publishToDocumentRoom.mockClear()
  })

  afterAll(async () => {
    if (!db) return
    await withPlatformAccess('test teardown', async () => {
      await db.execute(sql`DELETE FROM inbox_items WHERE organization_id = ${ORG}`)
      await db.execute(sql`DELETE FROM document_copy_runs WHERE organization_id = ${ORG}`)
      await db.execute(sql`DELETE FROM documents WHERE organization_id = ${ORG}`)
      await db.execute(sql`DELETE FROM project_folders WHERE organization_id = ${ORG}`)
      await db.execute(sql`DELETE FROM projects WHERE organization_id = ${ORG}`)
    })
    const { closeDb } = await import('@/lib/db')
    await closeDb()
  })

  it('is not made under a name the office holds back unless the person releases the name', async () => {
    await expect(create('Honorar Statiker')).rejects.toMatchObject({ code: 'UPLOAD_SCREENED' })
    expect(await create('Honorar Statiker', { screeningRelease: 'name' })).toMatchObject({ title: 'Honorar Statiker', mayEdit: true })
  })

  it('is there for a colleague as soon as it is made, empty and theirs to write in', async () => {
    const page = await create('Unbenannte Seite')
    expect(page).toMatchObject({ title: 'Unbenannte Seite', markdown: '\n', standing: 'settled', mayEdit: true, linkedFrom: [] })
    expect(await read(page.id, bert)).toMatchObject({ id: page.id, mayEdit: true })
    expect(await read(page.id, session(VIEWER))).toMatchObject({ id: page.id, mayEdit: false, editRefusal: { reason: 'no-right' } })
    expect((await create('Unbenannte Seite')).title).toBe('Unbenannte Seite 2')
    expect((await create('Besprechung EG/OG')).title).toBe('Besprechung EG/OG')
  })

  describe('sent again because its answer was lost', () => {
    const sending = (key = randomUUID()) => {
      const request = new Request(REQUEST, { headers: { [UPLOAD_KEY_HEADER]: key } })
      return (title: string, markdown?: string) =>
        as(anna, async () => (await service.createPage(anna, { kind: 'project', projectId }, { title, ...(markdown ? { markdown } : {}) }, request)).page)
    }
    const pagesNamed = async (title: string) =>
      Array.from(await as(anna, () => db.execute(sql`SELECT id FROM documents WHERE organization_id = ${ORG} AND coalesce(display_name, filename) LIKE ${`${title}%`}`))).length

    it('is the page the first sending made, with its text, and not a second one', async () => {
      const send = sending()
      const first = await send('Übernommen EG/OG', '# Wand')
      expect(await send('Übernommen EG/OG', '# Wand')).toMatchObject({ id: first.id, title: 'Übernommen EG/OG', markdown: '# Wand\n' })
      expect(await pagesNamed('Übernommen EG/OG')).toBe(1)
      expect(await versions(first.id)).toEqual(['1 published human', '2 draft human'])
      expect((await sending()('Übernommen EG/OG')).title).toBe('Übernommen EG/OG 2')
    })

    it('is finished when the first sending broke off after the page was made', async () => {
      const send = sending()
      const upload = mocks.files.upload.getMockImplementation() as (...args: unknown[]) => Promise<unknown>
      mocks.files.upload.mockImplementationOnce(upload).mockRejectedValueOnce(new Error('gone'))
      await expect(send('Abgebrochen', '# Dach')).rejects.toThrow('gone')
      expect(await send('Abgebrochen', '# Dach')).toMatchObject({ title: 'Abgebrochen', markdown: '# Dach\n' })
      expect(await pagesNamed('Abgebrochen')).toBe(1)
    })

    it('is one page when both sendings run at once', async () => {
      const send = sending()
      const [one, other] = await Promise.all([send('Gleichzeitig'), send('Gleichzeitig')])
      expect(other.id).toBe(one.id)
      expect(await pagesNamed('Gleichzeitig')).toBe(1)
    })
  })

  it('takes a page another tool’s fetch answered over in one call, and says what stayed behind', async () => {
    const { page, leftOut } = await byTheAgent(() =>
      as(anna, () => service.createPage(anna, { kind: 'project', projectId }, { title: 'Jour fixe', markdown: FETCHED_PAGE }, REQUEST)),
    )
    expect(page).toMatchObject({ title: 'Jour fixe', standing: 'agent_edit' })
    expect(page.markdown).toContain(':::callout{tone="tip" icon="💡"}\n**Zuerst lesen:** Hier steht alles.')
    expect(page.markdown).not.toContain('<callout')
    expect(leftOut).toContainEqual({ kind: 'page', name: 'Aufgaben', source: 'https://app.example.com/p/2' })
    expect(await edit(page.id, { insert: [{ markdown: '<b>Neu</b>', position: 'end' }] })).toMatchObject({ standing: 'agent_edit' })
    expect((await read(page.id)).markdown.trimEnd()).toMatch(/\n\n\*\*Neu\*\*$/)
  })

  it('keeps every save in one draft, shows it to colleagues at once, and becomes current after a quiet while', async () => {
    const { id } = await create('Aufbauten')
    await save(id, '# Dach')
    await save(id, '# Dach\n\nU-Wert 0,15', bert)
    expect(await versions(id)).toEqual(['1 published human', '2 draft human'])
    expect(await read(id, bert)).toMatchObject({ markdown: '# Dach\n\nU-Wert 0,15', standing: 'typing', editedBy: `Name von ${BERT}` })
    expect(await currentText(id)).toBe('\n')

    await settleAt(new Date())
    expect(await versions(id), 'nobody has been quiet for long enough').toEqual(['1 published human', '2 draft human'])

    mocks.declareDocuments.mockClear()
    await settleAt(later())
    expect(await versions(id)).toEqual(['1 superseded human', '2 published human'])
    expect(await currentText(id)).toBe('# Dach\n\nU-Wert 0,15')
    expect(mocks.declareDocuments).toHaveBeenCalledWith(ORG, [id])
    expect(await read(id, session(VIEWER)), 'a page that settled stays readable while the file service reads it').toMatchObject({ standing: 'settled' })

    await save(id, '# Dach\n\nU-Wert 0,12')
    expect(await versions(id)).toEqual(['1 superseded human', '2 published human', '3 draft human'])
  })

  it('lies with a decision as it read when it was attached, though somebody wrote in it a moment before and goes on after', async () => {
    const { documentToAttach } = await import('@/lib/project-decisions/sources')
    const attached = async (id: string) => (await as(anna, () => documentToAttach(anna, { organizationId: ORG, projectId }, id))).source.contentHash
    const hashOf = (text: string) => `sha256:${createHash('sha256').update(text).digest('hex')}`
    const { id } = await create('Protokoll Nutzergespräch')
    await save(id, '25 Haken')
    const then = await attached(id)
    expect(then).toBe(hashOf('25 Haken'))
    await save(id, '28 Haken')
    await settleAt(later())
    expect(await currentText(id)).toBe('28 Haken')
    const [kept] = Array.from(await as(anna, () => db.execute<{ file_id: string }>(sql`SELECT file_id FROM document_versions WHERE document_id = ${id}::uuid AND content_hash = ${then}`)))
    expect(new TextDecoder().decode(stored.get(kept.file_id))).toBe('25 Haken')
  })

  it('leaves no file behind that no version names', async () => {
    const before = stored.size
    const { id } = await create('Dateien')
    for (const text of ['a', 'ab', 'abc']) await save(id, text)
    expect(stored.size - before, 'the empty first version and the draft').toBe(2)
  })

  it('refuses a save over text the writer has not seen, and hands it to them', async () => {
    const { id, contentHash } = await create('Gleichzeitig')
    await save(id, 'Von Anna', anna, contentHash)
    mocks.captureServer.mockClear()
    await expect(save(id, 'Von Bert', bert, contentHash)).rejects.toMatchObject({
      status: 409,
      details: { reason: 'page_changed', markdown: 'Von Anna', standing: 'typing' },
    })
    expect(mocks.captureServer, 'the newer text reached them, so it counts as an open').toHaveBeenCalledWith(
      expect.objectContaining({ event: 'document_downloaded', distinctId: bert.userId, properties: expect.objectContaining({ document_id: id, access: 'open' }) }),
    )
  })

  it('takes two saves at once without losing either silently', async () => {
    const { id, contentHash } = await create('Wettlauf')
    const outcomes = await Promise.allSettled([save(id, 'eins', anna, contentHash), save(id, 'zwei', bert, contentHash)])
    expect(outcomes.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected'])
    expect(outcomes.find(({ status }) => status === 'rejected')).toMatchObject({ reason: { status: 409, details: { reason: 'page_changed' } } })
  })

  describe('an agent’s edit', () => {
    const currentVersionId = async (id: string) =>
      Array.from(await as(anna, () => db.execute<{ id: string }>(sql`SELECT published_version_id AS id FROM documents WHERE id = ${id}::uuid`)))[0].id

    it('is a version of its own over what the person had written, and becomes current by itself like a person’s', async () => {
      const { id } = await create('Checkliste')
      await save(id, '- [ ] Vermesser\n')
      expect(await append(id, '- [ ] Statiker')).toMatchObject({ standing: 'agent_edit', held: [] })
      await append(id, '- [ ] Prüfer')
      expect(await versions(id), 'what it writes in one go is one version').toEqual(['1 superseded human', '2 published human', '3 draft agent'])
      const before = await currentVersionId(id)
      expect(await read(id)).toMatchObject({ standing: 'agent_edit', markdown: '- [ ] Vermesser\n- [ ] Statiker\n- [ ] Prüfer\n', agentEdit: { beforeVersionId: before } })

      await settleAt(later(1))
      expect(await versions(id), 'it has not been quiet for long enough').toContain('3 draft agent')
      mocks.declareDocuments.mockClear()
      await settleAt(later())
      expect(await versions(id)).toEqual(['1 superseded human', '2 superseded human', '3 published agent'])
      expect(await currentText(id)).toBe('- [ ] Vermesser\n- [ ] Statiker\n- [ ] Prüfer\n')
      expect(mocks.declareDocuments).toHaveBeenCalledWith(ORG, [id])
      expect(await read(id), 'the page still says who wrote it, and what was there before').toMatchObject({
        standing: 'settled',
        agentEdit: { versionId: await currentVersionId(id), beforeVersionId: before },
      })
    })

    it('is told to the index as the agent’s, until a person edits the page', async () => {
      const { listDeclarableDocuments } = await import('@/lib/documents/repository/ingest-state')
      const byAgent = async (id: string) => (await as(anna, () => listDeclarableDocuments(ORG, [id])))[0].publishedByAgent
      const { id } = await create('Herkunft')
      await append(id, 'Vom Agenten.')
      await settleAt(later())
      expect(await byAgent(id)).toBe(true)
      await save(id, 'Vom Agenten, geprüft.')
      await settleAt(later())
      expect(await byAgent(id)).toBe(false)
    })

    it('settles when it has waited from before edits did so by themselves', async () => {
      const { id } = await create('Altbestand')
      await save(id, 'Bisher.')
      await append(id, 'Vom Agenten.')
      const ageBy = (minutes: number) =>
        as(anna, async () => {
          await db.execute(sql`UPDATE pages SET settles_at = NULL, edited_at = now() - make_interval(mins => ${minutes}::int) WHERE document_id = ${id}::uuid`)
          await db.execute(sql`UPDATE document_versions SET updated_at = now() - make_interval(mins => ${minutes}::int) WHERE document_id = ${id}::uuid`)
        })
      await ageBy(1)
      await settleAt(new Date())
      expect(await read(id)).toMatchObject({ standing: 'agent_edit' })
      await ageBy(3)
      await settleAt(new Date())
      expect(await read(id)).toMatchObject({ standing: 'settled', markdown: 'Bisher.\n\nVom Agenten.\n' })
    })

    it('is one version though two conversations write in it, and keeps who began it', async () => {
      const { id } = await create('Zwei Chats')
      const { rewrittenDraft, startedDraft } = await import('./draft-version')
      const { workingCopyOf } = await import('./working-copy')
      const { getAccessibleDocument } = await import('@/lib/documents/access')
      await save(id, 'Bisher.')
      await settleAt(later())
      await as(anna, async () => {
        const working = await workingCopyOf(await getAccessibleDocument(anna, id, 'write'))
        const { fileId, fileSize, contentHash, contentType } = working.published!
        const bytes = { fileId, fileSize, contentHash, contentType, screenedHash: null }
        const draft = await startedDraft(anna, working, bytes, { createdBy: ANNA, createdByActor: 'agent', createdInConversationId: 'chat-1' }, REQUEST)
        expect(await rewrittenDraft(working, draft!, bytes)).toMatchObject({ createdByActor: 'agent', createdInConversationId: 'chat-1' })
      })
    })

    it('stays a draft while it holds what the office keeps back, and a person’s own version replaces it', async () => {
      const { id } = await create('Zahlungsziel')
      await save(id, 'Zahlbar in 30 Tagen.')
      expect(await append(id, 'IBAN AT61 1904 3002 3457 3201')).toMatchObject({ standing: 'agent_edit', held: [{ kind: 'iban' }] })
      await settleAt(later())
      expect(await versions(id)).toEqual(['1 superseded human', '2 published human', '3 draft agent'])
      expect(await read(id)).toMatchObject({ held: [{ kind: 'iban' }], agentEdit: { beforeVersionId: await currentVersionId(id) } })

      expect(await save(id, 'Zahlbar in 30 Tagen, siehe Buchhaltung.')).toMatchObject({ standing: 'typing', held: [] })
      await settleAt(later())
      expect(await versions(id)).toEqual(['1 superseded human', '2 superseded human', '3 discarded agent', '4 published human'])
      expect(await read(id)).toMatchObject({ held: [], agentEdit: null })
    })

    it('hands its newer text to a person who was writing over what was held back', async () => {
      const { id } = await create('Zahlungsplan')
      await append(id, 'IBAN AT61 1904 3002 3457 3201')
      const { contentHash } = await read(id)
      const stores = mocks.files.upload.getMockImplementation()!
      mocks.files.upload.mockImplementationOnce(async (...sent: unknown[]) => {
        await append(id, 'Noch ein Satz.')
        return stores(...sent)
      })
      await expect(save(id, 'Ohne Bankdaten', anna, contentHash)).rejects.toMatchObject({
        status: 409,
        details: { reason: 'page_changed', markdown: expect.stringContaining('Noch ein Satz.'), standing: 'agent_edit' },
      })
      expect(await read(id)).toMatchObject({ standing: 'agent_edit', markdown: expect.stringContaining('Noch ein Satz.') })
    })

    it('stays when a person goes on writing, whose version is their own and leaves nothing to undo', async () => {
      const { id } = await create('Weiter')
      await append(id, 'Vom Agenten')
      await settleAt(later())
      await append(id, 'Noch etwas')
      await save(id, 'Vom Agenten\n\nNoch etwas, ergänzt\n')
      expect(await versions(id)).toEqual(['1 superseded human', '2 superseded agent', '3 published agent', '4 draft human'])
      expect(await read(id)).toMatchObject({ standing: 'typing', agentEdit: null })
      await expect(undo(id)).rejects.toMatchObject({ status: 409, details: { reason: 'nothing-open' } })
    })

    it('leaves nothing to undo or compare on a page it wrote from scratch', async () => {
      const page = await byTheAgent(() => create('Vom Agenten', { markdown: '# Neu' }))
      expect(await read(page.id)).toMatchObject({ standing: 'agent_edit', agentEdit: { beforeVersionId: null } })
      await expect(undo(page.id)).rejects.toMatchObject({ status: 409, details: { reason: 'nothing-open' } })
      await settleAt(later())
      expect(await read(page.id)).toMatchObject({ standing: 'settled', agentEdit: { beforeVersionId: null } })
    })

    describe('taken back by a person', () => {
      it('before it settled is as if it had not been written, and comes back as the agent’s', async () => {
        const { id } = await create('Vorher')
        await save(id, 'Bisher.')
        await append(id, 'Vom Agenten.')
        const { agentEdit } = await read(id)

        expect(await undo(id)).toMatchObject({ standing: 'settled', draftVersionId: null })
        expect(await versions(id)).toEqual(['1 superseded human', '2 published human', '3 discarded agent'])
        expect(await read(id)).toMatchObject({ markdown: 'Bisher.', agentEdit: null, editedBy: `Name von ${ANNA}` })

        expect(await bringBack(id, agentEdit!.versionId)).toMatchObject({ standing: 'agent_edit' })
        expect(await read(id)).toMatchObject({ markdown: 'Bisher.\n\nVom Agenten.\n', agentEdit: { beforeVersionId: await currentVersionId(id) } })
        await settleAt(later())
        expect(await versions(id)).toEqual(['1 superseded human', '2 superseded human', '3 discarded agent', '4 published agent'])
      })

      it('after it settled is a version of the person with the text before all of the agent’s edits', async () => {
        const { id } = await create('Nachher')
        await save(id, 'Bisher.')
        await append(id, 'Erstens.')
        await settleAt(later())
        await append(id, 'Zweitens.')
        await settleAt(later())
        const { agentEdit } = await read(id)

        expect(await undo(id, bert)).toMatchObject({ standing: 'typing' })
        expect(await read(id)).toMatchObject({ markdown: 'Bisher.', agentEdit: null, editedBy: `Name von ${BERT}` })
        expect(await bringBack(id, agentEdit!.versionId)).toMatchObject({ standing: 'settled' })
        expect(await read(id)).toMatchObject({ markdown: 'Bisher.\n\nErstens.\n\nZweitens.\n', agentEdit: { versionId: agentEdit!.versionId } })

        await undo(id)
        await settleAt(later())
        expect(await currentText(id)).toBe('Bisher.')
        expect((await versions(id)).at(-1)).toBe('6 published human')
      })

      it('goes back before a run of which one part had settled and one had not', async () => {
        const { id } = await create('Dazwischen')
        await save(id, 'Bisher.')
        await append(id, 'Erstens.')
        await settleAt(later())
        await append(id, 'Zweitens.')
        const { agentEdit } = await read(id)
        await undo(id)
        expect((await read(id)).markdown).toBe('Bisher.')
        await bringBack(id, agentEdit!.versionId)
        expect((await read(id)).markdown).toBe('Bisher.\n\nErstens.\n\nZweitens.\n')
      })

      it('loses nothing that was written in the meantime', async () => {
        const { id } = await create('Meanwhile')
        await save(id, 'Bisher.')
        const { contentHash } = await append(id, 'Vom Agenten.')
        const { agentEdit } = await read(id)
        await append(id, 'Noch mehr.')
        const stale = as(anna, () => undoing.decidePageEdit(anna, id, { act: 'undo', ifMatch: contentHash }, REQUEST))
        await expect(stale).rejects.toMatchObject({ status: 409, details: { reason: 'edit-changed' } })
        await undo(id)
        await save(id, 'Bisher, von Anna ergänzt.')
        await expect(bringBack(id, agentEdit!.versionId)).rejects.toMatchObject({ status: 409, details: { reason: 'nothing-open' } })
        expect((await read(id)).markdown).toBe('Bisher, von Anna ergänzt.')
      })

      it('is refused to the agent, to who may only read, and to another office', async () => {
        const { id } = await create('Entscheidung')
        await save(id, 'Bisher.')
        const { contentHash: ifMatch } = await append(id, 'Text')
        const deciding = (who: AuthorizedSession) => as(who, () => undoing.decidePageEdit(who, id, { act: 'undo', ifMatch }, REQUEST))
        await expect(byTheAgent(() => deciding(anna))).rejects.toMatchObject({ status: 403 })
        await expect(deciding(session(VIEWER))).rejects.toMatchObject({ status: 404 })
        await expect(deciding(session(ANNA, OTHER_ORG))).rejects.toMatchObject({ status: 404 })
        expect((await read(id)).markdown).toBe('Bisher.\n\nText\n')
      })
    })

    it('puts new blocks where it says, and writes the whole text anew in one field', async () => {
      const { id } = await create('Aufbau')
      await save(id, '# Dach\n\nText\n\n# Wand\n')
      await edit(id, { edits: [{ oldText: 'Text', newText: 'U-Wert 0,15' }], insert: [{ markdown: ':::callout{tone="note"}\nPrüfen\n:::', before: '# Wand' }] })
      expect((await read(id)).markdown).toBe('# Dach\n\nU-Wert 0,15\n\n:::callout{tone="note"}\nPrüfen\n:::\n\n# Wand\n')
      await edit(id, { wholeText: '# Neu' })
      expect((await read(id)).markdown).toBe('# Neu\n')
    })

    it('is refused word for word when it does not fit, and changes nothing', async () => {
      const { id } = await create('Genau')
      await save(id, 'EI 60 oder EI 60')
      const swap = (oldText: string, newText = 'EI 90') => edit(id, { edits: [{ oldText, newText }] })
      await expect(swap('REI 90')).rejects.toMatchObject({ status: 422, details: { field: 'edits[0].oldText', reason: 'not_found' } })
      await expect(swap('EI 60')).rejects.toMatchObject({ status: 422, details: { field: 'edits[0].oldText', reason: 'found_more_than_once', count: 2 } })
      await expect(swap('oder', 'oder')).rejects.toMatchObject({ status: 422, details: { reason: 'nothing_changed' } })
      await expect(edit(id, { insert: [{ markdown: 'Neu', after: '## Wand' }] })).rejects.toMatchObject({
        status: 422,
        details: { field: 'insert[0].after', reason: 'not_found' },
      })
      expect(await versions(id)).toEqual(['1 published human', '2 draft human'])
      await swap('oder EI 60')
      expect((await read(id)).markdown).toBe('EI 60 EI 90')
    })

    it('is refused with a passage id or a quote that does not stand there, where a person’s save is not', async () => {
      const { id: target } = await create('Quelle', { markdown: 'Mindestens 1,20 m' })
      const { id } = await create('Mit Quellen', { markdown: 'Text' })
      const wrong = `Neu :cite[Quelle]{document="${target}" quote="höchstens 40 m"}`
      await expect(append(id, 'Breite 1,20 m. [S45]')).rejects.toMatchObject({ status: 422, details: { reason: 'passage_id' } })
      await expect(append(id, wrong)).rejects.toMatchObject({ status: 422, details: { reason: 'quote_absent' } })
      await expect(byTheAgent(() => create('Nie angelegt', { markdown: wrong }))).rejects.toMatchObject({ status: 422 })
      expect(Array.from(await as(anna, () => db.execute(sql`SELECT 1 FROM documents WHERE organization_id = ${ORG} AND filename LIKE 'Nie angelegt%'`)))).toEqual([])
      expect((await read(id)).markdown.trim()).toBe('Text')
      await save(id, `${wrong} [S45]`)
      expect((await read(id)).markdown).toContain('höchstens 40 m')
    })

    it('never shows in a refusal what is masked, and does not write the whole text over it', async () => {
      const { id } = await create('Konto')
      await save(id, 'Vorab')
      await settleAt(later())
      const [{ file_id: fileId }] = Array.from(await as(anna, () => db.execute<{ file_id: string }>(sql`SELECT file_id FROM document_versions WHERE document_id = ${id}::uuid AND state = 'published'`)))
      stored.set(fileId, new TextEncoder().encode('Konto AT61 1904 3002 3457 3201 bei der Bank\n\nBaujahr 1904\n'))

      const refusal = await edit(id, { edits: [{ oldText: 'Konto [IBAN entfernt], Bank', newText: 'x' }] }).catch((error: Error) => error)
      expect(refusal).toMatchObject({ status: 422, message: expect.stringContaining('Konto [IBAN entfernt] bei der Bank') })
      expect(JSON.stringify([(refusal as Error).message, (refusal as { details?: unknown }).details])).not.toContain('AT61')
      await expect(edit(id, { edits: [{ oldText: 'Konto [IBAN entfernt]', newText: 'x' }] })).rejects.toMatchObject({ message: expect.stringContaining('masked for you') })
      await expect(edit(id, { edits: [{ oldText: 'Konto A', newText: 'x' }] }), 'a guess at what is masked is not confirmed').rejects.toMatchObject({ details: { reason: 'not_found' } })
      await expect(edit(id, { edits: [{ oldText: '1904', newText: '1905', replaceAll: true }] }), 'nor changed unseen').rejects.toMatchObject({ details: { reason: 'masked' } })
      await expect(edit(id, { wholeText: '# Neu' })).rejects.toMatchObject({ status: 422, details: { reason: 'masked', field: 'wholeText' } })
      await edit(id, { edits: [{ oldText: 'bei der Bank', newText: 'bei der Hausbank' }] })
      expect((await byTheAgent(() => read(id))).markdown).toBe('Konto [IBAN entfernt] bei der Hausbank\n\nBaujahr 1904\n')
    })

    it('waits for a draft someone has open and for a review, and the page says so before it is tried', async () => {
      const { id } = await create('Entwurf')
      await save(id, 'Von Anna')
      await as(anna, () => db.execute(sql`UPDATE pages SET settles_at = NULL WHERE document_id = ${id}::uuid`))
      const draft = await byTheAgent(() => read(id))
      expect(draft).toMatchObject({ standing: 'draft', mayEdit: false, editRefusal: { reason: 'open-draft' } })
      await expect(append(id, 'Neu')).rejects.toMatchObject({ status: 409, message: draft.editRefusal?.message, details: { reason: 'open-draft' } })
      expect(await read(id), 'a person goes on writing in it').toMatchObject({ mayEdit: true, editRefusal: null })

      await as(anna, () =>
        db.execute(sql`
          INSERT INTO document_version_reviews (organization_id, document_id, version_id, requested_by, requested_by_actor, requested_at)
          VALUES (${ORG}, ${id}::uuid, ${draft.draftVersionId}::uuid, ${ANNA}, 'human', now())`),
      )
      expect(await byTheAgent(() => read(id))).toMatchObject({ standing: 'in_review', mayEdit: false, editRefusal: { reason: 'in-review' } })
      expect(await read(id)).toMatchObject({ mayEdit: false, editRefusal: { reason: 'in-review' } })
      await expect(append(id, 'Neu')).rejects.toMatchObject({ status: 409, details: { reason: 'in-review', next: 'withdraw' } })
    })

    it('opens a page it makes as an edit too, and reads what the screening masks', async () => {
      const page = await byTheAgent(() => create('Vom Agenten', { markdown: '# Neu' }))
      expect(page).toMatchObject({ standing: 'agent_edit', markdown: '# Neu\n' })
      await save(page.id, 'Konto AT61 1904 3002 3457 3201')
      expect((await byTheAgent(() => read(page.id))).markdown).toBe('Konto [IBAN entfernt]')
    })
  })

  it('is pictured by how its working copy starts, masked for an agent, and by nothing for who may not open it', async () => {
    const { getDocumentThumbnail } = await import('@/lib/documents/document-delivery')
    const pictured = (who: AuthorizedSession, id: string) => as(who, () => getDocumentThumbnail(who, id))
    const { id } = await create('Bankdaten')
    expect(await pictured(anna, id)).toEqual({ url: null, opening: [] })
    await save(id, 'IBAN AT61 1904 3002 3457 3201')
    expect(await pictured(bert, id)).toEqual({ url: null, opening: [{ kind: 'text', runs: [{ text: 'IBAN AT61 1904 3002 3457 3201' }] }] })
    expect(JSON.stringify(await byTheAgent(() => pictured(anna, id)))).not.toContain('AT61 1904')
    await expect(pictured(session('user_elsewhere', OTHER_ORG), id)).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  describe('drawn on sheets', () => {
    const drawn = (id: string, { who = anna, versionId }: { who?: AuthorizedSession; versionId?: string } = {}): Promise<string> =>
      as(who, async () => {
        const { renderWikiPage } = await import('./page-rendition')
        const { strFromU8, unzipSync } = await import('fflate')
        mocks.files.pdf.mockImplementation(async (_org: string, _name: string, sent: { body: Uint8Array }) => new Response(new Uint8Array(sent.body)))
        const word = new Uint8Array(await (await renderWikiPage(who, id, versionId)).arrayBuffer())
        return strFromU8(unzipSync(word)['word/document.xml'] as Uint8Array)
      })

    it('shows the text as it stands now, and that of a version when one is asked for', async () => {
      const { id } = await create('Protokoll')
      await save(id, 'Erste Fassung')
      await settleAt(later())
      await save(id, 'Zweite Fassung')
      const [{ id: first }] = Array.from(
        await as(anna, () => db.execute<{ id: string }>(sql`SELECT id FROM document_versions WHERE document_id = ${id}::uuid AND state = 'published'`)),
      )

      expect(await drawn(id, { who: bert })).toContain('Zweite Fassung')
      const before = await drawn(id, { versionId: first })
      expect(before).toContain('Erste Fassung')
      expect(before).toContain('Protokoll')
      expect(before).not.toContain('Zweite')
    })

    it('masks for an agent what it would mask in the text, and names only what the reader may open', async () => {
      const other = await create('Nachtrag')
      const { id } = await create('Bankdaten')
      await save(id, `IBAN AT61 1904 3002 3457 3201\n\n::page[Alt]{href="${other.href}"}\n\n::page[Fremd]{href="/app/projects/p?doc=${randomUUID()}"}`)

      expect(await drawn(id)).toContain('AT61 1904')
      const forAgent = await byTheAgent(() => drawn(id))
      expect(forAgent).not.toContain('AT61 1904')
      expect(forAgent).toContain('Nachtrag')
      expect(forAgent).toContain('Für Sie nicht verfügbar')
    })

    it('holds a picture the reader may open, and leaves one that cannot be drawn to its words', async () => {
      const { NotFoundError } = await import('@/lib/api/errors')
      const { id: shown } = await create('Foto')
      const { id } = await create('Fotobericht')
      await save(id, `![Attika](/api/documents/${shown}/file)\n\n![Fremd](/api/documents/${randomUUID()}/file)`)
      mocks.files.picture.mockResolvedValue(new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0, 90, 0, 160, 3, 1, 0x22, 0, 2])))
      expect(await drawn(id)).toMatch(/<wp:extent cx="1524000" cy="857250"\/>[\s\S]*Attika[\s\S]*Fremd/)
      expect(mocks.files.picture).toHaveBeenCalledTimes(1)

      mocks.files.picture.mockRejectedValue(new NotFoundError())
      expect(await drawn(id)).not.toContain('<wp:extent')
    })

    it('does not exist for another office', async () => {
      const { id } = await create('Intern')
      await expect(drawn(id, { who: session('user_elsewhere', OTHER_ORG) })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    })
  })

  it('stays a draft while it holds what the office keeps back, says so, and settles once that is gone', async () => {
    const { id } = await create('Bankverbindung')
    expect(await save(id, 'IBAN AT61 1904 3002 3457 3201')).toMatchObject({ standing: 'typing', held: [{ kind: 'iban' }] })
    await settleAt(later())
    expect(await versions(id)).toEqual(['1 published human', '2 draft human'])
    expect((await read(id, bert)).held).toEqual([{ kind: 'iban' }])
    expect(await byTheAgent(() => read(id))).toMatchObject({ mayEdit: false, editRefusal: { reason: 'held' } })
    await expect(append(id, 'Neu')).rejects.toMatchObject({ status: 409, details: { reason: 'held' } })

    expect(await save(id, 'Siehe Buchhaltung')).toMatchObject({ held: [] })
    await settleAt(later())
    expect(await currentText(id)).toBe('Siehe Buchhaltung')
  })

  describe('links', () => {
    it('show on the page they name, only to who may open both, and go when the text goes', async () => {
      const target = await create('Brandschutz')
      const source = await create('Schulbau')
      const href = `/app/projects/${projectId}/files?doc=${target.id}`
      await save(source.id, `Siehe [Brandschutz](${href}) und [weg](/app/office-shelf?doc=${randomUUID()})`)

      expect((await read(target.id)).linkedFrom).toEqual([{ id: source.id, title: 'Schulbau', href: `/app/projects/${projectId}/files?doc=${source.id}`, icon: null }])
      expect((await read(source.id)).links).toEqual([{ id: target.id, title: 'Brandschutz', href, icon: null }])

      await save(source.id, 'Ohne Verweis')
      expect((await read(target.id)).linkedFrom).toEqual([])
    })

    it('are said to be cut where a page holds more of them than are read', async () => {
      const { listLinkedDocumentIds } = await import('./repository')
      const targets = [await create('Keller'), await create('Dachboden')]
      const source = await create('Übersicht')
      await save(source.id, targets.map(({ id }) => `[Seite](/app/projects/${projectId}/files?doc=${id})`).join(' '))
      expect(await listLinkedDocumentIds(source.id, ORG, 1)).toMatchObject({ links: [expect.any(String)], linksCut: true })
      expect(await listLinkedDocumentIds(source.id, ORG, 2)).toMatchObject({ linksCut: false })
      expect((await read(source.id)).linksCut).toBe(false)
    })

    it('count a document the page cites, whose source each reader sees with their own rights', async () => {
      const { readCitedSources } = await import('./cited-sources')
      const target = await create('Messprotokoll', { markdown: 'Die Laufbreite beträgt 1,20 m.' })
      const cite = (quote: string) => `:cite[Protokoll]{document="${target.id}" quote="${quote}"}`
      const source = await create('Treppe', { markdown: `Breite 1,20 m ${cite('beträgt 1,20 m')} und ${cite('beträgt 2 m')}` })
      const href = `/app/projects/${projectId}/files?doc=${target.id}`
      const sourcesFor = async (who: AuthorizedSession) => (await as(who, () => readCitedSources(who, source.id))).sources

      expect((await read(target.id)).linkedFrom.map(({ id }) => id)).toEqual([source.id])
      expect(await sourcesFor(bert)).toMatchObject([
        { title: 'Messprotokoll', documentId: target.id, standing: 'verbatim', href: `${href}&highlight=${encodeURIComponent('beträgt 1,20 m')}` },
        { title: 'Messprotokoll', standing: 'absent' },
      ])
      await expect(sourcesFor(session(ANNA, OTHER_ORG))).rejects.toMatchObject({ status: 404 })
      const own = await as(bert, async () => (await service.createPage(bert, { kind: 'personal', userId: BERT }, { title: 'Eigenes', markdown: 'Geheim' }, REQUEST)).page)
      await save(source.id, `x :cite[Von Bert]{document="${own.id}"}`)
      expect(await sourcesFor(bert)).toMatchObject([{ title: 'Eigenes', documentId: own.id }])
      expect(await sourcesFor(anna)).toMatchObject([{ title: 'Von Bert', documentId: null, href: null, standing: 'no-document' }])
    })

    it('lead back from a page to the one it was made in, and down to those made in it', async () => {
      const parent = await create('Handbuch')
      const child = await create('Kapitel 1', { parentId: parent.id })
      const second = await create('Kapitel 2', { parentId: parent.id })
      expect(child.parent).toEqual({ id: parent.id, title: 'Handbuch', href: parent.href, icon: null })
      expect((await read(parent.id)).children).toEqual([child, second].map(({ id, title, href, icon }) => ({ id, title, href, icon })))
      expect((await read(child.id)).siblings.map(({ id }) => id)).toEqual([child.id, second.id])
      expect(parent.siblings).toEqual([])
      expect(child).toMatchObject({ href: `/app/projects/${projectId}/files?doc=${child.id}`, children: [] })
    })

    it('gives a page an icon that shows wherever it is named, and only who may write it may change it', async () => {
      const [book, chapter] = [await create('Leitbild'), await create('Baustelle')]
      await as(anna, () => service.arrangePage(anna, chapter.id, { parentId: book.id }))
      const marked = await as(anna, () => service.arrangePage(anna, chapter.id, { icon: '🏗️' }))
      expect(marked.icon).toBe('🏗️')
      expect((await read(book.id)).children.map(({ title, icon }) => [title, icon])).toEqual([['Baustelle', '🏗️']])
      expect((await read(chapter.id)).parent?.icon).toBeNull()
      const stranger = session(ANNA, OTHER_ORG)
      await expect(as(stranger, () => service.arrangePage(stranger, chapter.id, { icon: '🚀' }))).rejects.toMatchObject({ status: 404 })
      expect((await as(anna, () => service.arrangePage(anna, chapter.id, { icon: null }))).icon).toBeNull()
  })

  it('puts a page into another and takes it out again, and never into itself', async () => {
      const [book, chapter, detail] = [await create('Handbuch'), await create('Kapitel'), await create('Detail')]
      const place = (id: string, parentId: string | null, who = anna) => as(who, () => service.arrangePage(who, id, { parentId }))

      expect((await place(chapter.id, book.id)).parent?.id).toBe(book.id)
      await place(detail.id, chapter.id)
      for (const inside of [book.id, chapter.id, detail.id]) await expect(place(book.id, inside)).rejects.toMatchObject({ status: 409, details: { reason: 'inside-itself' } })
      expect((await read(book.id)).children.map(({ title }) => title)).toEqual(['Kapitel'])

      const { pageFactsOf } = await import('./shelf-facts')
      const listed = [book, chapter].map(({ id, filename }) => ({ id, filename, contentType: 'text/markdown' }))
      const facts = await as(anna, () => pageFactsOf(anna, [...listed, { id: detail.id, filename: 'Schnitt.pdf', contentType: 'application/pdf' }]))
      expect(Object.fromEntries([...facts].map(([id, { parent }]) => [id, parent]))).toEqual({ [book.id]: null, [chapter.id]: { id: book.id, title: book.title } })
      expect(facts.size).toBe(2)
      expect((await as(session(ANNA, OTHER_ORG), () => pageFactsOf(session(ANNA, OTHER_ORG), listed))).size).toBe(0)

      expect((await place(chapter.id, null)).parent).toBeNull()
      expect((await read(chapter.id)).children.map(({ title }) => title)).toEqual(['Detail'])
      expect((await place(book.id, detail.id)).parent?.id).toBe(detail.id)
    })
  })

  describe('a copy', () => {
    const duplicate = (id: string, who = anna) => as(who, () => service.duplicatePage(who, id, REQUEST))

    it('holds what was typed last, lies in the same page, and is current at once', async () => {
      const [book, target] = [await create('Handbuch'), await create('Brandschutz')]
      const chapter = await create('Bemusterung', { parentId: book.id })
      const typed = `Siehe [Brandschutz](/app/projects/${projectId}/files?doc=${target.id})`
      await save(chapter.id, typed)

      const copy = await duplicate(chapter.id, bert)

      expect(copy).toMatchObject({ title: 'Bemusterung (Kopie)', markdown: typed, standing: 'settled', parent: { id: book.id }, links: [{ id: target.id }] })
      expect(copy.id).not.toBe(chapter.id)
      expect(await read(chapter.id)).toMatchObject({ title: 'Bemusterung', markdown: typed, standing: 'typing' })
      expect((await duplicate(chapter.id)).title).not.toBe(copy.title)
    })

    it('and every other page keep a slash in the title, which only the stored file goes without', async () => {
      const page = await create('Details 1/50')
      expect(page).toMatchObject({ title: 'Details 1/50' })
      expect(await duplicate(page.id)).toMatchObject({ title: 'Details 1/50 (Kopie)' })
      const { renameDocument } = await import('@/lib/documents/document-edits')
      const renamed = await as(anna, () => renameDocument(anna, page.id, 'EG/OG.md', REQUEST, 'keep_both'))
      expect(renamed).toMatchObject({ filename: 'Details 1-50.md', displayName: 'EG/OG.md' })
      expect((await create('EG/OG')).title).toBe('EG/OG 2')
    })

    it('is what copying among files takes too: the words typed last, and none that are held back', async () => {
      const page = await create('Raumbuch')
      const { getAccessibleDocument } = await import('@/lib/documents/access')
      const { withNewestBytes } = await import('./working-copy')
      const copied = () => as(anna, async () => withNewestBytes(await getAccessibleDocument(anna, page.id, 'read'), async ({ fileId }) => new TextDecoder().decode(stored.get(fileId))))
      await save(page.id, 'Sichtbeton im Foyer')
      expect(await copied()).toBe('Sichtbeton im Foyer')
      await settleAt(later())
      await save(page.id, 'IBAN AT61 1904 3002 3457 3201')
      expect(await copied()).toBe('Sichtbeton im Foyer')
    })

    it('made among files stays the agent’s text too, until a person edits the page', async () => {
      const { id } = await create('Leistungsbild unter Dateien')
      await append(id, 'Vom Agenten.')
      for (const moment of ['before', 'after'] as const) {
        const copyId = await copiedAmongFiles(id)
        expect(await read(copyId), `${moment} it settled`).toMatchObject({ markdown: 'Vom Agenten.\n', standing: 'settled', agentEdit: { beforeVersionId: null } })
        expect(await versions(copyId)).toEqual(['1 published agent'])
        await settleAt(later())
      }
      await save(id, 'IBAN AT61 1904 3002 3457 3201')
      expect(await read(await copiedAmongFiles(id)), 'a text held back is not copied, so the words are still the agent’s').toMatchObject({ markdown: 'Vom Agenten.\n', agentEdit: { beforeVersionId: null } })
      await save(id, 'Vom Agenten, geprüft.')
      expect(await read(await copiedAmongFiles(id))).toMatchObject({ markdown: 'Vom Agenten, geprüft.', agentEdit: null })
    })

    it('stays a draft while it holds what the office keeps back', async () => {
      const page = await create('Zahlung')
      const { markdown } = await save(page.id, 'IBAN AT61 1904 3002 3457 3201').then(() => read(page.id))
      expect(await duplicate(page.id)).toMatchObject({ markdown, standing: 'typing', held: [{ kind: 'iban' }] })
    })

    it('stays the agent’s text when a person copies what no person has edited, and is theirs once one has', async () => {
      const { id } = await create('Leistungsbild')
      await append(id, 'Vom Agenten.')
      const settledAgain = async (copyId: string) => {
        await settleAt(later())
        return read(copyId)
      }
      for (const moment of ['before', 'after'] as const) {
        const copy = await duplicate(id, bert)
        expect(copy, `${moment} it settled`).toMatchObject({ markdown: 'Vom Agenten.\n', agentEdit: { beforeVersionId: null }, editedBy: `Name von ${BERT}` })
        expect(await settledAgain(copy.id)).toMatchObject({ standing: 'settled', agentEdit: { beforeVersionId: null } })
        expect((await versions(copy.id)).at(-1)).toBe('2 published agent')
      }
      await save(id, 'Vom Agenten, geprüft.')
      expect(await duplicate(id, bert)).toMatchObject({ standing: 'settled', agentEdit: null })
    })

    it('is made by the agent too, through the same operation', async () => {
      const page = await create('Baustellenordnung', { markdown: 'Helm auf.' })
      const copy = await byTheAgent(() => duplicate(page.id))
      expect((await read(copy.id)).markdown).toBe((await read(page.id)).markdown)
    })

    it('is not made under a name the office holds back, though a person once released it', async () => {
      const page = await create('Honorar Tragwerk', { screeningRelease: 'name' })
      await expect(duplicate(page.id)).rejects.toMatchObject({ code: 'UPLOAD_SCREENED' })
    })

    it('is refused to who may only read, and to another office', async () => {
      const page = await create('Vergabe')
      await expect(duplicate(page.id, session(VIEWER))).rejects.toMatchObject({ status: 404 })
      await expect(duplicate(page.id, session(ANNA, OTHER_ORG))).rejects.toMatchObject({ status: 404 })
    })
  })

  describe('an Anmerkung on its words', () => {
    const DEADLINE = { exact: 'bis Freitag', prefix: 'Der Statiker liefert ', suffix: '.' }

    const markOn = async (documentId: string, versionId: string | null) => {
      const [mark] = await as(anna, () =>
        annotations.insertDocumentAnnotations({
          organizationId: ORG,
          documentId,
          versionId,
          authorKind: 'person',
          createdBy: ANNA,
          marks: [
            {
              page: 1, shape: 'point', x: 0.5, y: 0.5, w: null, h: null, kind: 'hint', body: 'Welcher Freitag?', basis: null, assigneeUserId: null, dueOn: null,
              anchor: 'passage', passageExact: DEADLINE.exact, passagePrefix: DEADLINE.prefix, passageSuffix: DEADLINE.suffix,
            },
          ],
        }),
      )
      const now = async () => {
        const row = await as(anna, () => annotations.findDocumentAnnotation(ORG, documentId, mark.id))
        return { words: row?.passageExact, versionId: row?.versionId }
      }
      return now
    }
    const publishedVersionOf = async (id: string) =>
      Array.from(await as(anna, () => db.execute<{ id: string }>(sql`SELECT published_version_id AS id FROM documents WHERE id = ${id}::uuid`)))[0].id
    const settled = async (title: string, markdown: string) => {
      const page = await create(title)
      await save(page.id, markdown)
      await settleAt(later())
      return page.id
    }

    it('goes along when the words are reworded, and stays with the page when it settles', async () => {
      const id = await settled('Termine', 'Der Statiker liefert bis Freitag.\n')
      const mark = await markOn(id, await publishedVersionOf(id))
      await save(id, 'Kick-off am Montag.\n\nDer Statiker liefert bis kommenden Freitag.\n')
      expect(await mark()).toMatchObject({ words: 'bis kommenden Freitag' })
      await settleAt(later())
      expect(await mark()).toEqual({ words: 'bis kommenden Freitag', versionId: await publishedVersionOf(id) })
    })

    it('goes along with an edit of the agent, and back when a person undoes it', async () => {
      const id = await settled('Rückweg', 'Der Statiker liefert bis Freitag.\n')
      const mark = await markOn(id, await publishedVersionOf(id))
      await edit(id, { edits: [{ oldText: 'bis Freitag', newText: 'bis zum Freitag' }] })
      expect(await mark()).toMatchObject({ words: 'bis zum Freitag' })
      await undo(id)
      expect(await mark()).toEqual({ words: 'bis Freitag', versionId: await publishedVersionOf(id) })
    })
  })

  describe('in the office library, for a colleague who does not manage it', () => {
    const LIBRARY = { kind: 'office_shelf' } as const
    const inLibrary = (title: string, more: { folderId?: string; markdown?: string } = {}, who = anna) =>
      as(who, async () => (await service.createPage(who, LIBRARY, { title, ...more }, REQUEST)).page)
    const move = async (documentId: string, folderId: string | null, who = bert) =>
      as(who, async () => (await import('@/lib/documents/move-to-folder')).moveDocumentToFolder({ documentId, folderId }, who))
    const folder = async (name: string): Promise<string> => {
      const [row] = Array.from(
        await as(anna, () =>
          db.execute<{ id: string }>(
            sql`INSERT INTO project_folders (organization_id, scope, name, path) VALUES (${ORG}, 'office_shelf', ${name}, ${name}) RETURNING id`,
          ),
        ),
      )
      return row.id
    }

    it('is written, moved, put in the bin and brought back by everyone in the office', async () => {
      const page = await inLibrary('Bürohandbuch', { markdown: 'Wir gießen Freitags.' })
      expect(await read(page.id, bert)).toMatchObject({ mayEdit: true })
      await save(page.id, 'Wir gießen Montags.', bert)
      expect((await read(page.id)).markdown).toBe('Wir gießen Montags.')

      const place = await folder('Organisation')
      expect(await move(page.id, place)).toMatchObject({ ok: true })
      const bin = await import('@/lib/projects/document-bin')
      await as(bert, () => bin.moveDocumentToBin(bert, page.id))
      await expect(read(page.id)).rejects.toMatchObject({ status: 404 })
      expect(await as(bert, () => bin.restoreDocumentFromBin(bert, page.id))).toMatchObject({ folderId: place })
      expect(await read(page.id)).toMatchObject({ title: 'Bürohandbuch' })
    })

    it('is written by the agent too, which every colleague may undo, also once it settled', async () => {
      const page = await inLibrary('Urlaub', { markdown: 'Eintragen.' })
      expect(await append(page.id, 'Rechtzeitig.')).toMatchObject({ standing: 'agent_edit' })
      await settleAt(later())
      expect(await read(page.id, bert)).toMatchObject({ standing: 'settled', agentEdit: { beforeVersionId: expect.any(String) } })
      await undo(page.id, bert)
      expect((await read(page.id)).markdown).toBe('Eintragen.\n')
      expect(await byTheAgent(() => inLibrary('Protokollvorlage', { markdown: 'Ort, Datum' }))).toMatchObject({ standing: 'agent_edit' })
    })

    it('stays out of the norms, which who manages them keeps', async () => {
      const { STANDARDS_FOLDER_NAME } = await import('@/lib/office-shelf/standards-folder')
      const norms = await folder(STANDARDS_FOLDER_NAME)
      await expect(inLibrary('Eigene Norm', { folderId: norms })).rejects.toMatchObject({ status: 403 })
      const page = await inLibrary('Kein Regelwerk')
      await expect(move(page.id, norms)).rejects.toMatchObject({ status: 403 })
    })

    it('opens no file of the library', async () => {
      const [plan] = Array.from(
        await as(anna, () =>
          db.execute<{ id: string }>(
            sql`INSERT INTO documents (organization_id, scope, collection_name, filename, content_type, authored_by, created_by, status) VALUES (${ORG}, 'office_shelf', 'coll', 'Preisliste.pdf', 'application/pdf', 'user', ${ANNA}, 'completed') RETURNING id`,
          ),
        ),
      )
      await expect(move(plan.id, null)).rejects.toMatchObject({ status: 403 })
      const bin = await import('@/lib/projects/document-bin')
      await expect(as(bert, () => bin.moveDocumentToBin(bert, plan.id))).rejects.toMatchObject({ status: 403 })
    })

    it('does not exist for another office', async () => {
      const page = await inLibrary('Intern')
      await expect(read(page.id, session(BERT, OTHER_ORG))).rejects.toMatchObject({ status: 404 })
    })
  })

  describe('on one’s own shelf', () => {
    const own = (title: string, who = anna) =>
      as(who, async () => (await service.createPage(who, { kind: 'personal', userId: who.userId }, { title, markdown: 'Nur für mich.' }, REQUEST)).page)

    it('is written by its owner and by the agent working for them, and found by nobody else', async () => {
      const page = await own('Notizen')
      await save(page.id, 'Noch mehr.')
      expect(await append(page.id, 'Vom Agenten.')).toMatchObject({ standing: 'agent_edit' })
      await settleAt(later())
      const { agentEdit } = await read(page.id)
      await undo(page.id)
      expect((await read(page.id)).markdown).toBe('Noch mehr.')
      await bringBack(page.id, agentEdit!.versionId)
      expect((await read(page.id)).markdown).toBe('Noch mehr.\n\nVom Agenten.\n')
      expect(await byTheAgent(() => own('Vom Agenten'))).toMatchObject({ standing: 'agent_edit' })
      await expect(read(page.id, bert)).rejects.toMatchObject({ status: 404 })
      await expect(as(bert, () => service.savePage(bert, page.id, { markdown: 'x', ifMatch: page.contentHash }))).rejects.toMatchObject({ status: 404 })
    })
  })

  describe('while somebody saves it', () => {
    const NEWER = 'Zuletzt getippt.'
    const typed = async (title: string) => {
      const { id } = await create(title)
      await save(id, 'Zuerst getippt.')
      return id
    }
    const savesMeanwhile = (id: string, markdown = NEWER) => void (meanwhile = () => save(id, markdown, bert))

    it('opens with the text that was saved', async () => {
      const id = await typed('Gelesen')
      savesMeanwhile(id)
      const page = await read(id)
      expect(page).toMatchObject({ markdown: NEWER, standing: 'typing', editedBy: `Name von ${BERT}` })
      expect(page.contentHash).toBe((await read(id)).contentHash)
    })

    it('is edited on the text that was saved', async () => {
      const id = await typed('Bearbeitet')
      savesMeanwhile(id)
      await as(anna, () => service.editPage(anna, id, { insert: [{ markdown: 'Dazu.', position: 'end' }] }))
      expect((await read(id)).markdown).toBe(`${NEWER}\n\nDazu.\n`)
    })

    it('is copied with the text that was saved', async () => {
      const id = await typed('Kopiert')
      savesMeanwhile(id)
      expect((await as(anna, () => service.duplicatePage(anna, id, REQUEST))).markdown).toBe(NEWER)
      const { withNewestBytes } = await import('./working-copy')
      const { getAccessibleDocument } = await import('@/lib/documents/access')
      savesMeanwhile(id, 'Noch neuer.')
      const copied = await as(anna, async () => withNewestBytes(await getAccessibleDocument(anna, id, 'read'), async ({ fileId }) => (await import('./working-copy')).storedText(ORG, fileId)))
      expect(copied).toBe('Noch neuer.')
    })

    it('is pictured and drawn as it was saved, the draft by its version too', async () => {
      const { getDocumentThumbnail } = await import('@/lib/documents/document-delivery')
      const { readVersionContent } = await import('@/lib/documents/version-content')
      const id = await typed('Bild')
      savesMeanwhile(id)
      expect(JSON.stringify(await as(anna, () => getDocumentThumbnail(anna, id)))).toContain(NEWER)
      const { draftVersionId } = await read(id)
      savesMeanwhile(id, 'Noch neuer.')
      expect(await as(anna, () => readVersionContent(anna, id, draftVersionId!))).toBe('Noch neuer.')
    })

    it('has its sources read from the text that was saved, and is a source by that text', async () => {
      const { readCitedSources } = await import('./cited-sources')
      const target = await typed('Zitiert')
      const { id } = await create('Zitierend')
      const citing = `:cite[Zitiert]{document="${target}" quote="${NEWER}"}`
      await save(id, 'Ohne Quelle')
      savesMeanwhile(id, citing)
      const sources = async () => (await as(anna, () => readCitedSources(anna, id))).sources
      expect(await sources()).toMatchObject([{ documentId: target, standing: 'absent' }])
      mocks.files.pages.mockImplementationOnce(async (_org: string, fileId: string) => {
        await save(target, NEWER, bert)
        return [await mocks.files.page(ORG, fileId)]
      })
      expect(await sources()).toMatchObject([{ documentId: target, standing: 'verbatim' }])
    })

    it('does not go to the bin as the page somebody read before that, and does as the one it is now', async () => {
      const bin = await import('@/lib/projects/document-bin')
      const binAsRead = (ifMatch: string) => as(anna, () => bin.moveDocumentToBin(anna, id, REQUEST, { ifMatch }))
      const { id, contentHash } = await create('Leer')
      const saved = await save(id, NEWER, bert)

      await expect(binAsRead(contentHash)).rejects.toMatchObject({ status: 409, details: { reason: 'page_changed' } })
      expect((await read(id)).markdown).toBe(NEWER)

      await expect(binAsRead(saved.contentHash)).resolves.toMatchObject({ documentId: id })
      await expect(as(anna, () => bin.moveDocumentToBin(anna, id, REQUEST))).rejects.toThrow('already in the bin')
    })

    it('hands who writes on it, or takes an edit back, the newer text instead of calling the page gone', async () => {
      const id = await typed('Mit Anmerkung')
      await as(anna, () =>
        annotations.insertDocumentAnnotations({
          organizationId: ORG, documentId: id, versionId: null, authorKind: 'person', createdBy: ANNA,
          marks: [{
            page: 1, shape: 'point', x: 0.5, y: 0.5, w: null, h: null, kind: 'hint', body: 'Wann?', basis: null, assigneeUserId: null, dueOn: null,
            anchor: 'passage', passageExact: 'getippt', passagePrefix: null, passageSuffix: null,
          }],
        }),
      )
      const { contentHash } = await read(id)
      savesMeanwhile(id)
      await expect(as(anna, () => service.savePage(anna, id, { markdown: 'Von Anna', ifMatch: contentHash }))).rejects.toMatchObject({ status: 409, details: { reason: 'page_changed', markdown: NEWER } })

      await append(id, 'Vom Agenten.')
      const { contentHash: ifMatch } = await read(id)
      mocks.files.bytes.mockImplementationOnce(async (_org: string, before: string) => new Response(new Uint8Array(stored.get(before)!)))
      meanwhile = () => byTheAgent(() => as(anna, () => service.editPage(anna, id, { insert: [{ markdown: 'Noch mehr.', position: 'end' }] })))
      await expect(as(anna, () => undoing.decidePageEdit(anna, id, { act: 'undo', ifMatch }, REQUEST))).rejects.toMatchObject({ status: 409, details: { reason: 'edit-changed' } })
      expect((await read(id)).markdown).toContain('Noch mehr.')
    })

    it('is still called missing when its file is really gone, without asking again', async () => {
      const id = await typed('Verloren')
      const [{ file_id: fileId }] = Array.from(await as(anna, () => db.execute<{ file_id: string }>(sql`SELECT file_id FROM document_versions WHERE document_id = ${id}::uuid AND state = 'draft'`)))
      stored.delete(fileId)
      mocks.files.bytes.mockClear()
      await expect(read(id)).rejects.toMatchObject({ status: 410, code: 'FILE_MISSING' })
      expect(mocks.files.bytes).toHaveBeenCalledTimes(1)
    })

    it('becomes current with exactly the newest text, checked before, and not with one that came while it settled', async () => {
      const id = await typed('Setzt sich')
      const makeDue = () => as(anna, () => db.execute(sql`UPDATE pages SET settles_at = now() - interval '1 second' WHERE document_id = ${id}::uuid`))
      const savedAfterReading = async (markdown: string) => {
        await makeDue()
        mocks.files.bytes.mockImplementationOnce(async (_org: string, fileId: string) => {
          const before = new Response(new Uint8Array(stored.get(fileId)!))
          await save(id, markdown)
          return before
        })
        await settleAt(new Date())
      }
      await savedAfterReading('IBAN AT61 1904 3002 3457 3201')
      expect(await versions(id), 'nobody checked that text yet').toEqual(['1 published human', '2 draft human'])
      expect(await read(id)).toMatchObject({ held: [{ kind: 'iban' }], standing: 'typing' })

      await save(id, 'Zuerst.')
      await savedAfterReading(NEWER)
      expect(await versions(id)).toEqual(['1 published human', '2 draft human'])
      expect(await read(id)).toMatchObject({ standing: 'typing', markdown: NEWER })

      mocks.declareDocuments.mockClear()
      await settleAt(later())
      expect(await versions(id)).toEqual(['1 superseded human', '2 published human'])
      expect(await currentText(id)).toBe(NEWER)
      expect(mocks.declareDocuments).toHaveBeenCalledWith(ORG, [id])
      const [{ is_screened: isScreened }] = Array.from(
        await as(anna, () => db.execute<{ is_screened: boolean }>(sql`SELECT screened_hash = content_hash AS is_screened FROM documents WHERE id = ${id}::uuid`)),
      )
      expect(isScreened).toBe(true)
    })

    it('waits for its own quiet while when a save takes the file from under the sweep', async () => {
      const id = await typed('Weitergetippt')
      await as(anna, () => db.execute(sql`UPDATE pages SET settles_at = now() - interval '1 second' WHERE document_id = ${id}::uuid`))
      savesMeanwhile(id)
      const sweep = await settleAt(new Date())
      expect(sweep).toMatchObject({ failed: 0 })
      expect(await read(id)).toMatchObject({ standing: 'typing', markdown: NEWER })
      await settleAt(later())
      expect(await currentText(id)).toBe(NEWER)
    })
  })

  it('tells who saved it who wrote last and when, by the name colleagues know them by', async () => {
    const { id } = await create('Zuletzt')
    await save(id, 'Von Anna')
    const saved = await save(id, 'Von Bert', bert)
    const { editedAt, editedBy } = await read(id)
    expect(saved).toMatchObject({ editedBy: `Name von ${BERT}`, editedAt })
    expect(await save(id, 'Von Bert', anna), 'a save that changes nothing leaves it theirs').toMatchObject({ editedAt, editedBy })
    await append(id, 'Vom Agenten.')
    expect(await undo(id, anna)).toMatchObject({ editedBy: `Name von ${ANNA}`, editedAt: (await read(id)).editedAt })
  })

  describe('moved over a page of the same name', () => {
    const IBAN = 'IBAN AT61 1904 3002 3457 3201'
    const twoOfOneName = async (title: string) => {
      const [{ id: folderId }] = Array.from(
        await as(anna, () =>
          db.execute<{ id: string }>(sql`INSERT INTO project_folders (organization_id, project_id, scope, name, path) VALUES (${ORG}, ${projectId}::uuid, 'project', ${title}, ${title}) RETURNING id`),
        ),
      )
      const { moveDocumentToFolder } = await import('@/lib/documents/move-to-folder')
      const moved = (documentId: string) => as(anna, () => moveDocumentToFolder({ documentId, folderId, onConflict: 'replace' }, anna, { request: REQUEST }))
      const there = await create(title)
      await save(there.id, 'Vorher dort')
      await settleAt(later())
      await moved(there.id)
      const here = await create(title)
      await save(here.id, 'Zuerst')
      await settleAt(later())
      return { there: there.id, here: here.id, move: () => moved(here.id) }
    }
    const isInBin = async (id: string) => {
      const [row] = Array.from(
        await as(anna, () =>
          db.execute<{ binned: boolean | null }>(sql`SELECT folder.deleted_at IS NOT NULL AS binned FROM documents d LEFT JOIN project_folders folder ON folder.id = d.folder_id WHERE d.id = ${id}::uuid`),
        ),
      )
      return row.binned
    }

    it('brings along what was typed last, and leaves the agent’s text marked', async () => {
      const typed = await twoOfOneName('Eben getippt, dann verschoben')
      await save(typed.here, 'Zuletzt getippt')
      expect(await typed.move()).toMatchObject({ ok: true, replacedInto: typed.there })
      expect(await read(typed.there)).toMatchObject({ markdown: 'Zuletzt getippt', standing: 'settled', agentEdit: null })
      expect(await isInBin(typed.here)).toBe(true)

      const written = await twoOfOneName('Vom Agenten, dann verschoben')
      await append(written.here, 'Vom Agenten.')
      await written.move()
      expect(await read(written.there)).toMatchObject({ markdown: 'Zuerst\n\nVom Agenten.\n', agentEdit: { beforeVersionId: expect.any(String) } })
    })

    it('brings along what is held back too, still held back', async () => {
      const { there, here, move } = await twoOfOneName('Bankdaten, dann verschoben')
      await save(here, IBAN)
      await move()
      expect(await read(there)).toMatchObject({ markdown: IBAN, standing: 'typing', held: [{ kind: 'iban' }] })
      await settleAt(later())
      expect(await currentText(there)).toBe('Zuerst')
      expect(await isInBin(here)).toBe(true)
    })

    it('brings held text over what somebody types there, which stays in the history', async () => {
      const { there, here, move } = await twoOfOneName('Beide in Arbeit')
      await save(here, IBAN)
      await save(there, 'Dort getippt', bert)
      await move()
      expect(await read(there)).toMatchObject({ markdown: IBAN, standing: 'typing', held: [{ kind: 'iban' }] })
      expect((await versions(there)).slice(-3)).toEqual(['3 superseded human', '4 published human', '5 draft human'])
    })

    it('is what everybody sees there, though somebody was typing', async () => {
      const { there, here, move } = await twoOfOneName('Dort wird getippt')
      await save(there, 'Dort getippt', bert)
      mocks.publishToDocumentRoom.mockClear()
      await move()
      const shown = await read(there)
      expect(shown).toMatchObject({ markdown: 'Zuerst', standing: 'settled', editedBy: `Name von ${ANNA}` })
      expect(await versions(there)).toEqual(['1 superseded human', '2 superseded human', '3 superseded human', '4 published human'])
      expect(mocks.publishToDocumentRoom).toHaveBeenLastCalledWith(there, expect.objectContaining({ kind: 'content.changed', contentHash: shown.contentHash, actor: expect.objectContaining({ userId: ANNA }) }))
      expect(await isInBin(here)).toBe(true)
    })
  })

  describe('replaced from outside while somebody types', () => {
    const upload = (title: string, text: string) =>
      as(anna, async () => {
        const { uploadToShelf } = await import('@/lib/documents/shelf-upload')
        const file = new File([text], `${title}.md`, { type: 'text/markdown' })
        return uploadToShelf(anna, { kind: 'project', projectId }, { file, folderId: null, onConflict: 'replace' }, REQUEST)
      })
    const typedOver = async (title: string, typed: string) => {
      const { id } = await create(title)
      await save(id, 'Bisher')
      await settleAt(later())
      await save(id, typed, bert)
      mocks.publishToDocumentRoom.mockClear()
      return id
    }

    it('shows an uploaded text at once, keeps what was typed in the history, and settles what is typed next', async () => {
      const target = await create('Verwiesen')
      const id = await typedOver('Hochgeladen', `Siehe [Verwiesen](${target.href})`)
      expect(await upload('Hochgeladen', 'Von der Platte')).toMatchObject({ documentId: id })
      const shown = await read(id, bert)
      expect(shown).toMatchObject({ markdown: 'Von der Platte', standing: 'settled', editedBy: `Name von ${ANNA}`, links: [] })
      expect(await versions(id)).toEqual(['1 superseded human', '2 superseded human', '3 superseded human', '4 published human'])
      expect(mocks.publishToDocumentRoom).toHaveBeenLastCalledWith(id, expect.objectContaining({ kind: 'content.changed', contentHash: shown.contentHash }))
      await save(id, 'Von der Platte, ergänzt', bert)
      await settleAt(later())
      expect(await currentText(id)).toBe('Von der Platte, ergänzt')
    })

    it('shows a copy made over it', async () => {
      const id = await typedOver('Kopie darüber', 'Getippt')
      const source = await create('Vorlage')
      await save(source.id, 'Aus der Vorlage')
      expect(await copiedAmongFiles(source.id, { name: 'Kopie darüber.md', choice: 'replace', replaces: id })).toBe(id)
      expect(await read(id)).toMatchObject({ markdown: 'Aus der Vorlage', standing: 'settled' })
      expect((await versions(id)).slice(-2)).toEqual(['3 superseded human', '4 published human'])
    })

    it('stays with who uploaded it until the screening has judged a text the office keeps back', async () => {
      const id = await typedOver('Hochgeladene Bankdaten', 'Getippt')
      await upload('Hochgeladene Bankdaten', 'IBAN AT61 1904 3002 3457 3201')
      expect(await read(id)).toMatchObject({ markdown: 'IBAN AT61 1904 3002 3457 3201' })
      await expect(read(id, bert)).rejects.toMatchObject({ status: 404 })
    })

    it('goes back to the current text when that is what is uploaded', async () => {
      const id = await typedOver('Alter Stand', 'Getippt')
      await upload('Alter Stand', 'Bisher')
      expect(await read(id)).toMatchObject({ markdown: 'Bisher', standing: 'settled' })
      expect((await versions(id)).slice(-2)).toEqual(['3 superseded human', '4 published human'])
    })

    it('keeps held text as discarded, and what is saved while the new version is made', async () => {
      const held = await typedOver('Zurückgestellt', 'IBAN AT61 1904 3002 3457 3201')
      await upload('Zurückgestellt', 'Von der Platte')
      expect(await read(held)).toMatchObject({ markdown: 'Von der Platte', standing: 'settled', held: [] })
      expect((await versions(held)).slice(-2)).toEqual(['3 discarded human', '4 published human'])

      const busy = await typedOver('Mitten im Satz', 'Getippt')
      mocks.declareDocuments.mockImplementationOnce(async () => {
        await save(busy, 'Weitergetippt', bert)
        return []
      })
      await upload('Mitten im Satz', 'Von der Platte')
      expect(await read(busy)).toMatchObject({ markdown: 'Von der Platte', standing: 'settled' })
      expect((await versions(busy)).slice(-3)).toEqual(['3 superseded human', '4 discarded human', '5 published human'])
    })

    it('is left alone while in review, and by the agent while a person’s text is held there', async () => {
      const id = await typedOver('Zur Prüfung', 'Getippt')
      const { draftVersionId, ...before } = await read(id)
      const { transitionDocumentVersion } = await import('@/lib/documents/lifecycle')
      await as(bert, () => transitionDocumentVersion(bert, id, draftVersionId!, 'submit', { reviewerUserIds: [ANNA] }))
      await expect(upload('Zur Prüfung', 'Von der Platte')).rejects.toMatchObject({ status: 409, details: { reason: 'in-review', next: 'withdraw' } })
      expect(await read(id)).toMatchObject({ markdown: before.markdown, standing: 'in_review' })
      expect(await currentText(id)).toBe('Bisher')

      const held = await typedOver('Von Hand geschrieben', 'IBAN AT61 1904 3002 3457 3201')
      await expect(byTheAgent(() => upload('Von Hand geschrieben', 'Vom Agenten'))).rejects.toMatchObject({ status: 409, details: { reason: 'held' } })
      expect(await versions(held)).toEqual(['1 superseded human', '2 published human', '3 draft human'])
    })
  })

  describe('decided by a person', () => {
    type Decision = 'file' | 'approve' | 'submit' | 'withdraw' | 'discard'
    const RIGHT_ASKED_AFTER_THE_CHECK: Record<Decision, { right: string; asked: number }> = {
      file: { right: 'project:documents:generate', asked: 1 },
      approve: { right: 'project:edit', asked: 1 },
      submit: { right: 'project:edit,project:documents:write', asked: 1 },
      withdraw: { right: 'project:documents:write,project:edit', asked: 2 },
      discard: { right: 'project:documents:write,project:edit', asked: 2 },
    }
    const decidedWhile = async (id: string, versionId: string, op: Decision, happens: () => Promise<unknown>, input: { reviewerUserIds?: string[] } = {}) => {
      const { transitionDocumentVersion } = await import('@/lib/documents/lifecycle')
      const { requireProjectAccess } = await import('@/lib/authz/projects')
      const answers = vi.mocked(requireProjectAccess).getMockImplementation()!
      const { right, asked: times } = RIGHT_ASKED_AFTER_THE_CHECK[op]
      let left = times
      vi.mocked(requireProjectAccess).mockImplementation(async (...asked) => {
        if (left > 0 && [asked[2]].flat().join() === right) {
          left -= 1
          if (left === 0) await happens()
        }
        return answers(...asked)
      })
      try {
        return await as(anna, () => transitionDocumentVersion(anna, id, versionId, op, input))
      } finally {
        vi.mocked(requireProjectAccess).mockImplementation(answers)
        expect(left, 'the text changed between the check and the write').toBe(0)
      }
    }
    const CHANGED_MEANWHILE = { status: 409, message: 'The version changed while you were deciding', details: { op: expect.any(String) } }

    it('becomes current only with the text that was checked', async () => {
      const { id } = await create('Freigabe')
      const { draftVersionId } = await save(id, 'Geprüft')
      await expect(decidedWhile(id, draftVersionId!, 'file', () => save(id, 'Danach getippt', bert))).rejects.toMatchObject(CHANGED_MEANWHILE)
      expect(await versions(id)).toEqual(['1 published human', '2 draft human'])

      const { transitionDocumentVersion } = await import('@/lib/documents/lifecycle')
      const submit = () => as(bert, () => transitionDocumentVersion(bert, id, draftVersionId!, 'submit', { reviewerUserIds: [ANNA] }))
      await submit()
      const reworked = async () => {
        await as(bert, () => transitionDocumentVersion(bert, id, draftVersionId!, 'withdraw', {}))
        await save(id, 'Danach geändert', bert)
        await submit()
      }
      await expect(decidedWhile(id, draftVersionId!, 'approve', reworked)).rejects.toMatchObject(CHANGED_MEANWHILE)
      expect(await currentText(id)).toBe('\n')
      await as(anna, () => transitionDocumentVersion(anna, id, draftVersionId!, 'approve', {}))
      expect(await currentText(id)).toBe('Danach geändert')
    })

    it('is submitted, discarded and withdrawn only with the text that was checked', async () => {
      const { id } = await create('Abgabe')
      const { draftVersionId } = await save(id, 'Gesehen')
      const { transitionDocumentVersion } = await import('@/lib/documents/lifecycle')
      const saved = (text: string) => () => save(id, text, bert)
      await expect(decidedWhile(id, draftVersionId!, 'submit', saved('Nach dem Abgeben getippt'), { reviewerUserIds: [BERT] })).rejects.toMatchObject(CHANGED_MEANWHILE)
      expect(await read(id)).toMatchObject({ markdown: 'Nach dem Abgeben getippt', standing: 'typing' })
      await expect(decidedWhile(id, draftVersionId!, 'discard', saved('Nach dem Verwerfen getippt'))).rejects.toMatchObject(CHANGED_MEANWHILE)
      expect(await read(id)).toMatchObject({ markdown: 'Nach dem Verwerfen getippt', standing: 'typing' })

      const submit = () => as(bert, () => transitionDocumentVersion(bert, id, draftVersionId!, 'submit', { reviewerUserIds: [ANNA] }))
      await submit()
      const reworked = async () => {
        await as(bert, () => transitionDocumentVersion(bert, id, draftVersionId!, 'withdraw', {}))
        await save(id, 'Neu abgegeben', bert)
        await submit()
      }
      await expect(decidedWhile(id, draftVersionId!, 'withdraw', reworked)).rejects.toMatchObject(CHANGED_MEANWHILE)
      expect(await read(id)).toMatchObject({ markdown: 'Neu abgegeben', standing: 'in_review' })
    })
  })

  describe('taken back to an older version', () => {
    const restoring = async (id: string, versionNumber: number, who = anna) => {
      const { restoreVersion } = await import('./restore-version')
      const [{ id: versionId }] = Array.from(
        await as(anna, () => db.execute<{ id: string }>(sql`SELECT id FROM document_versions WHERE document_id = ${id}::uuid AND version_number = ${versionNumber}`)),
      )
      return as(who, () => restoreVersion(who, id, versionId, { request: REQUEST }))
    }
    const settledTwice = async (title: string, first: string, second: string) => {
      const { id } = await create(title)
      for (const text of [first, second]) {
        await save(id, text)
        await settleAt(later())
      }
      return id
    }

    it('says so to who has it open, and becomes current and searchable after a quiet while', async () => {
      const target = await create('Ziel')
      const first = `Siehe [Ziel](${target.href})`
      const id = await settledTwice('Zurück', first, 'Ohne Verweis')
      mocks.publishToDocumentRoom.mockClear()

      const restored = await restoring(id, 2, bert)

      expect(await read(id)).toMatchObject({ markdown: first, standing: 'typing', editedBy: `Name von ${BERT}`, links: [{ id: target.id }] })
      expect(mocks.publishToDocumentRoom).toHaveBeenCalledWith(id, expect.objectContaining({ kind: 'content.changed', contentHash: restored.contentHash, actor: expect.objectContaining({ userId: BERT, kind: 'person' }) }))
      mocks.declareDocuments.mockClear()
      await settleAt(later())
      expect(await versions(id)).toEqual(['1 superseded human', '2 superseded human', '3 superseded human', '4 published human'])
      expect(await currentText(id)).toBe(first)
      expect(mocks.declareDocuments).toHaveBeenCalledWith(ORG, [id])
    })

    it('stays held back, and says why, when the older text holds what the office keeps back', async () => {
      const id = await settledTwice('Alte Bankdaten', 'Vorab', 'Später')
      const [{ file_id: fileId }] = Array.from(
        await as(anna, () => db.execute<{ file_id: string }>(sql`SELECT file_id FROM document_versions WHERE document_id = ${id}::uuid AND version_number = 2`)),
      )
      stored.set(fileId, new TextEncoder().encode('IBAN AT61 1904 3002 3457 3201'))
      await restoring(id, 2)
      expect(await read(id)).toMatchObject({ standing: 'typing', held: [{ kind: 'iban' }] })
      await settleAt(later())
      expect(await currentText(id)).toBe('Später')
    })

    it('works right after typing, which stays in the history', async () => {
      const id = await settledTwice('Eben getippt', 'Erstens', 'Zweitens')
      await save(id, 'Drittens', bert)
      await restoring(id, 2)
      expect(await read(id)).toMatchObject({ markdown: 'Erstens', standing: 'typing', held: [], editedBy: `Name von ${ANNA}` })
      expect((await versions(id)).slice(-3)).toEqual(['3 superseded human', '4 published human', '5 draft human'])
      expect(await currentText(id)).toBe('Drittens')
      await settleAt(later())
      expect((await versions(id)).slice(-2)).toEqual(['4 superseded human', '5 published human'])
      expect(await currentText(id)).toBe('Erstens')
    })

    it('works for the version that was current while somebody typed', async () => {
      const id = await settledTwice('Doch wieder', 'Erstens', 'Zweitens')
      await save(id, 'Drittens')
      await restoring(id, 3)
      expect(await read(id)).toMatchObject({ markdown: 'Zweitens', standing: 'typing' })
      expect((await versions(id)).slice(-2)).toEqual(['4 published human', '5 draft human'])
    })

    it('keeps an edit of the agent in the history as the agent’s', async () => {
      const id = await settledTwice('Agent und Mensch', 'Erstens', 'Zweitens')
      await append(id, 'Vom Agenten.')
      await restoring(id, 2)
      expect(await read(id)).toMatchObject({ markdown: 'Erstens', standing: 'typing', agentEdit: null })
      expect((await versions(id)).slice(-2)).toEqual(['4 published agent', '5 draft human'])
    })

    it('loses nothing a colleague saves in the meantime', async () => {
      const id = await settledTwice('Zu zweit', 'Erstens', 'Zweitens')
      await save(id, 'Drittens')
      meanwhile = async () => {
        meanwhile = () => save(id, 'Viertens', bert)
      }
      mocks.declareDocuments.mockImplementationOnce(async () => {
        await save(id, 'Fünftens', bert)
        return []
      })
      await restoring(id, 2)
      expect(await read(id)).toMatchObject({ markdown: 'Erstens', standing: 'typing' })
      expect((await versions(id)).slice(-3)).toEqual(['4 superseded human', '5 published human', '6 draft human'])
      expect(await currentText(id)).toBe('Fünftens')
    })

    it('never makes current what is held back or waits for somebody to file it, and keeps it as discarded', async () => {
      const id = await settledTwice('Nicht freigegeben', 'Erstens', 'Zweitens')
      await save(id, 'IBAN AT61 1904 3002 3457 3201')
      await restoring(id, 2)
      expect(await read(id)).toMatchObject({ markdown: 'Erstens', standing: 'typing', held: [] })
      expect((await versions(id)).slice(-3)).toEqual(['3 published human', '4 discarded human', '5 draft human'])

      await as(anna, () => db.execute(sql`UPDATE pages SET settles_at = NULL WHERE document_id = ${id}::uuid`))
      expect(await read(id)).toMatchObject({ standing: 'draft' })
      mocks.publishToDocumentRoom.mockClear()
      const shown = await restoring(id, 3)
      expect(shown, 'it is the current one again, so there is no new version').toMatchObject({ versionNumber: 3, state: 'published' })
      expect(await read(id)).toMatchObject({ markdown: 'Zweitens', standing: 'settled', held: [] })
      expect((await versions(id)).slice(-3)).toEqual(['3 published human', '4 discarded human', '5 discarded human'])
      expect(mocks.publishToDocumentRoom).toHaveBeenCalledWith(id, expect.objectContaining({ kind: 'content.changed', contentHash: shown.contentHash }))
    })

    it('works when a new file became current while somebody typed', async () => {
      const id = await settledTwice('Überholt', 'Erstens', 'Zweitens')
      await save(id, 'Drittens')
      await as(anna, () => db.execute(sql`UPDATE document_versions SET base_version_id = NULL WHERE document_id = ${id}::uuid AND version_number = 4`))
      await restoring(id, 2)
      expect((await versions(id)).slice(-3)).toEqual(['3 published human', '4 discarded human', '5 draft human'])
    })

    it('waits for a review somebody asked for, and leaves what was typed alone when it is refused', async () => {
      const id = await settledTwice('In Prüfung', 'Erstens', 'Zweitens')
      const { draftVersionId } = await save(id, 'Drittens')
      await expect(restoring(id, 4)).rejects.toMatchObject({ status: 409, details: { reason: 'not-signed-off' } })
      expect((await versions(id)).at(-1)).toBe('4 draft human')
      const { transitionDocumentVersion } = await import('@/lib/documents/lifecycle')
      await as(anna, () => transitionDocumentVersion(anna, id, draftVersionId!, 'submit', { reviewerUserIds: [BERT] }))
      await expect(restoring(id, 2)).rejects.toMatchObject({ status: 409, details: { reason: 'in-review', next: 'withdraw' } })
      expect(await read(id)).toMatchObject({ markdown: 'Drittens', standing: 'in_review' })
      expect((await versions(id)).at(-1)).toMatch(/^4 (draft|in_review) human$/)
    })

    it('is for a file that is no page a draft somebody files, as before', async () => {
      const id = await settledTwice('Plan', 'Erstens', 'Zweitens')
      await as(anna, () => db.execute(sql`UPDATE documents SET filename = 'Plan.pdf', content_type = 'application/pdf' WHERE id = ${id}::uuid`))
      mocks.publishToDocumentRoom.mockClear()
      await restoring(id, 2)
      await settleAt(later())
      expect((await versions(id)).at(-1)).toBe('4 draft human')
      expect(mocks.publishToDocumentRoom).not.toHaveBeenCalled()
    })

    it('changes nothing for who may only read, for another office, and for the version that is current', async () => {
      const id = await settledTwice('Bleibt', 'Erstens', 'Zweitens')
      const before = await read(id)
      mocks.publishToDocumentRoom.mockClear()
      await expect(restoring(id, 2, session(VIEWER))).rejects.toMatchObject({ status: 404 })
      await expect(restoring(id, 2, session(ANNA, OTHER_ORG))).rejects.toMatchObject({ status: 404 })
      await expect(restoring(id, 3)).rejects.toMatchObject({ status: 409, details: { reason: 'already-current' } })
      expect(await read(id)).toEqual(before)
      expect(mocks.publishToDocumentRoom).not.toHaveBeenCalled()
    })
  })

  it('puts a line that names somebody into their inbox once it settles, and only there', async () => {
    const { id } = await create('Türen')
    await save(id, 'Lift prüft :person[Bert]{user="user_bert"}, nicht :person[Vera]{user="user_viewer"}.\n')
    await settleAt(later())
    await save(id, 'Lift prüft :person[Bert]{user="user_bert"} bis Freitag.\n')
    await settleAt(later())
    const items = Array.from(
      await as(anna, () =>
        db.execute<{ recipient_user_id: string; actor_user_id: string; count: number; payload: { subject: string; excerpt: string } }>(
          sql`SELECT recipient_user_id, actor_user_id, count, payload FROM inbox_items WHERE type = 'document.mentioned' AND resource_id = ${id}`,
        ),
      ),
    )
    expect(items).toMatchObject([
      { recipient_user_id: BERT, actor_user_id: ANNA, count: 1, payload: { subject: 'Türen', excerpt: 'Lift prüft @Bert, nicht @Vera.' } },
    ])
  })

  it('does not exist for another office', async () => {
    const { id } = await create('Intern')
    const stranger = session('user_stranger', OTHER_ORG)
    await expect(read(id, stranger)).rejects.toMatchObject({ status: 404 })
    await expect(as(stranger, () => service.savePage(stranger, id, { markdown: 'x', ifMatch: 'y' }))).rejects.toMatchObject({ status: 404 })
  })
})
