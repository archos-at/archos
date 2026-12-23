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
import { FETCHED_PAGE } from './fetched-page.fixtures'
import type { EditPageRequest } from './page-wire'

const mocks = vi.hoisted(() => ({
  files: { upload: vi.fn(), forgetFile: vi.fn(), bytes: vi.fn(), pdf: vi.fn(), picture: vi.fn() },
  declareDocuments: vi.fn(async (..._args: unknown[]) => []),
  publishToDocumentRoom: vi.fn(async (..._args: unknown[]) => undefined),
  writer: { by: 'person' } as DraftWriter,
  captureServer: vi.fn(),
}))
vi.mock('@/lib/analytics/posthog-server', () => ({ captureServer: mocks.captureServer }))
vi.mock('@/lib/files/client', async (original) => ({ ...(await original<typeof import('@/lib/files/client')>()), files: mocks.files }))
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
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let withPlatformAccess: typeof import('@/lib/db/tenant-context').withPlatformAccess
  let service: typeof import('./service')
  let settle: typeof import('./settle')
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
  const append = (id: string, text: string) => edit(id, { insert: [{ markdown: text, position: 'end' }] })
  const later = (minutes = 5) => new Date(Date.now() + minutes * 60_000)
  const settleAt = (when: Date) => withPlatformAccess('page settling', () => settle.settleQuietPages(when))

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
    mocks.files.bytes.mockImplementation(async (_org: string, id: string) => {
      const bytes = stored.get(id)
      if (!bytes) throw new Error(`no file ${id}`)
      return new Response(new Uint8Array(bytes))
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
    mocks.writer = PERSON
    mocks.declareDocuments.mockClear()
    mocks.publishToDocumentRoom.mockClear()
  })

  afterAll(async () => {
    if (!db) return
    await withPlatformAccess('test teardown', async () => {
      await db.execute(sql`DELETE FROM inbox_items WHERE organization_id = ${ORG}`)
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
    expect((await create('Besprechung EG/OG')).title).toBe('Besprechung EG-OG')
  })

  it('takes a page another tool’s fetch answered over in one call, as an edit to keep or undo, and says what stayed behind', async () => {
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
    it('is a version of its own over what the person had written, which a person undoes with one click', async () => {
      const { id } = await create('Checkliste')
      await save(id, '- [ ] Vermesser\n')
      const saved = await append(id, '- [ ] Statiker')
      expect(saved.standing).toBe('agent_edit')
      expect(await versions(id)).toEqual(['1 superseded human', '2 published human', '3 draft agent'])
      expect(await read(id)).toMatchObject({
        standing: 'agent_edit',
        markdown: '- [ ] Vermesser\n- [ ] Statiker\n',
        baseMarkdown: '- [ ] Vermesser\n',
      })
      await settleAt(later())
      expect(await versions(id), 'what an agent wrote waits for a person').toContain('3 draft agent')

      const undone = await as(anna, () => service.decidePageEdit(anna, id, { keep: false, ifMatch: saved.contentHash }, REQUEST))
      expect(undone.standing).toBe('settled')
      expect((await read(id)).markdown).toBe('- [ ] Vermesser\n')
    })

    it('is kept by a person who says so, and by one who goes on writing', async () => {
      const { id } = await create('Weiter')
      const kept = await append(id, 'Vom Agenten')
      await as(anna, () => service.decidePageEdit(anna, id, { keep: true, ifMatch: kept.contentHash }, REQUEST))
      expect(await currentText(id)).toBe('Vom Agenten\n')

      await append(id, 'Noch etwas')
      await save(id, 'Vom Agenten\n\nNoch etwas, ergänzt\n')
      expect(await versions(id)).toEqual(['1 superseded human', '2 superseded agent', '3 published agent', '4 draft human'])
    })

    it('puts new blocks where it says, and writes the whole text anew in one field', async () => {
      const { id } = await create('Aufbau')
      await save(id, '# Dach\n\nText\n\n# Wand\n')
      await edit(id, { edits: [{ oldText: 'Text', newText: 'U-Wert 0,15' }], insert: [{ markdown: ':::callout{tone="note"}\nPrüfen\n:::', before: '# Wand' }] })
      expect((await read(id)).markdown).toBe('# Dach\n\nU-Wert 0,15\n\n:::callout{tone="note"}\nPrüfen\n:::\n\n# Wand\n')
      await edit(id, { wholeText: '# Neu' })
      expect(await read(id)).toMatchObject({ markdown: '# Neu\n', baseMarkdown: '# Dach\n\nText\n\n# Wand\n' })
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

    it('cannot be kept by the agent itself', async () => {
      const { id } = await create('Entscheidung')
      const saved = await append(id, 'Text')
      const deciding = byTheAgent(() => as(anna, () => service.decidePageEdit(anna, id, { keep: true, ifMatch: saved.contentHash }, REQUEST)))
      await expect(deciding).rejects.toMatchObject({ status: 403 })
    })

    it('opens a page it makes as an edit too, and reads what the screening masks', async () => {
      const page = await byTheAgent(() => create('Vom Agenten', { markdown: '# Neu' }))
      expect(page).toMatchObject({ standing: 'agent_edit', markdown: '# Neu\n' })
      await as(anna, () => service.decidePageEdit(anna, page.id, { keep: true, ifMatch: page.contentHash }, REQUEST))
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

    it('is what copying among files takes too: the words typed last, and none that are held back', async () => {
      const page = await create('Raumbuch')
      const { getAccessibleDocument } = await import('@/lib/documents/access')
      const { newestBytesOf } = await import('./working-copy')
      const copied = () => as(anna, async () => new TextDecoder().decode(stored.get((await newestBytesOf(await getAccessibleDocument(anna, page.id, 'read'))).fileId)))
      await save(page.id, 'Sichtbeton im Foyer')
      expect(await copied()).toBe('Sichtbeton im Foyer')
      await settleAt(later())
      await save(page.id, 'IBAN AT61 1904 3002 3457 3201')
      expect(await copied()).toBe('Sichtbeton im Foyer')
    })

    it('stays a draft while it holds what the office keeps back', async () => {
      const page = await create('Zahlung')
      const { markdown } = await save(page.id, 'IBAN AT61 1904 3002 3457 3201').then(() => read(page.id))
      expect(await duplicate(page.id)).toMatchObject({ markdown, standing: 'typing', held: [{ kind: 'iban' }] })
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
      const edited = await edit(id, { edits: [{ oldText: 'bis Freitag', newText: 'bis zum Freitag' }] })
      expect(await mark()).toMatchObject({ words: 'bis zum Freitag' })
      await as(anna, () => service.decidePageEdit(anna, id, { keep: false, ifMatch: edited.contentHash }, REQUEST))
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

    it('is written by the agent too, as an edit to keep or undo', async () => {
      const page = await inLibrary('Urlaub', { markdown: 'Eintragen.' })
      expect(await append(page.id, 'Rechtzeitig.')).toMatchObject({ standing: 'agent_edit' })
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
      expect(await byTheAgent(() => own('Vom Agenten'))).toMatchObject({ standing: 'agent_edit' })
      await expect(read(page.id, bert)).rejects.toMatchObject({ status: 404 })
      await expect(as(bert, () => service.savePage(bert, page.id, { markdown: 'x', ifMatch: page.contentHash }))).rejects.toMatchObject({ status: 404 })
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
