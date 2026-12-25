/**
 * @vitest-environment node
 *
 *   bash scripts/rls-test-db.sh --only bff/projects/subpage-bin.integration.spec.ts
 *
 *   (project root)      Handbuch.md > Bäder.md > Fliesen.md
 *                       Handbuch.md > Dach.md
 *   Verträge/  gf: write, bh: read   Handbuch.md > Honorar.md > Nachtrag.md
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { sql } from 'drizzle-orm'
import {
  BH,
  COLLECTION,
  GF,
  ORG,
  USER,
  access,
  admin,
  bh,
  bin,
  claimable,
  closeBinFixtures,
  db,
  declaration,
  declaredIds,
  folder,
  folderState,
  gf,
  hold,
  ids,
  inOrg,
  inTenant,
  insertFolder,
  makeDue,
  manager,
  openBinFixtures,
  pl,
  projectId,
  queueRow,
  releaseHolds,
  url,
  wipe,
  withPlatformAccess,
} from './folder-bin.fixtures'
import { publish } from '@/lib/realtime/hub'
import { restrictedCollectionName } from '@/lib/authz/folder-access-rule'
import { projectShelf } from '@/lib/documents/shelf'
import type { AuthorizedSession } from '@/lib/auth/types'

vi.mock('@/lib/realtime/hub', () => ({ publish: vi.fn(async () => undefined) }))
vi.mock('@/lib/files/declaration', () => ({ declareDocuments: vi.fn(async () => []) }))
vi.mock('@/lib/audit/service', () => ({ recordAuditEvent: vi.fn(async () => undefined) }))
vi.mock('@/lib/sharing/directory', () => ({ loadOrganizationDirectory: vi.fn(async () => new Map()) }))
vi.mock('@/lib/documents/document-edits', () => ({
  eraseShelfDocument: vi.fn(async (doc: { id: string; organizationId: string; projectId: string }) => {
    const { deleteProjectDocument } = await import('@/lib/documents/repository')
    await deleteProjectDocument(doc.id, doc.organizationId, doc.projectId)
    return true
  }),
}))
vi.mock('@/lib/authz/projects', async () => {
  const { NotFoundError } = await import('@/lib/api/errors')
  return {
    requireProjectAccess: vi.fn(async (session: { permissions: string[] }, _projectId: string, needed: string | readonly string[]) => {
      const asked = Array.isArray(needed) ? needed : [needed]
      if (!asked.some((permission) => session.permissions.includes(permission))) throw new NotFoundError()
      return { role: session.permissions.includes('project:manage') ? 'project-admin' : 'project-editor', closed: false, readsBecauseClosed: false }
    }),
  }
})
vi.mock('@/lib/auth/membership-roles', () => ({ resolveMembershipRoles: vi.fn(async () => null) }))
vi.mock('@/lib/authz/folder-roles', async () => {
  const { levelsOf } = await import('@/lib/projects/folder-bin.fixtures')
  return { heldFolderLevels: vi.fn(async (_org: string, membershipId: string) => levelsOf(membershipId)) }
})

const page: Record<string, string> = {}
const reader = { ...pl, permissions: ['project:view'] } as AuthorizedSession
const administrator = { ...admin, permissions: [...admin.permissions, ...manager.permissions] } as AuthorizedSession

let documentBin: typeof import('./document-bin')
let pageRows: typeof import('@/lib/pages/repository')
let runJob: typeof import('./document-bin-runs/job')
let runs: typeof import('./document-bin-runs/service')

async function insertPage(filename: string, parentId: string | null, folderId: string | null = null, collection = COLLECTION): Promise<string> {
  const [id] = ids(
    await inOrg(() =>
      db.execute<{ id: string }>(sql`
        INSERT INTO documents (organization_id, created_by, filename, file_id, collection_name, content_type, status, scope, project_id, folder_id)
        VALUES (${ORG}, ${USER}, ${filename}, gen_random_uuid(), ${collection}, 'text/markdown', 'completed', 'project', ${projectId}::uuid, ${folderId}::uuid)
        RETURNING id`)
    )
  )
  await inOrg(() =>
    db.execute(sql`INSERT INTO pages (document_id, organization_id, parent_document_id, edited_by) VALUES (${id}::uuid, ${ORG}, ${parentId}::uuid, ${USER})`)
  )
  return id
}

interface Lies {
  name: string
  folder: string | null
  parent: string | null
  binned: boolean
}

async function lies(id: string): Promise<Lies> {
  const [row] = await inOrg(() =>
    db.execute<{ filename: string; folder_id: string | null; parent_document_id: string | null; binned: boolean }>(sql`
      SELECT d.filename, d.folder_id, p.parent_document_id, coalesce(f.deleted_at IS NOT NULL, false) AS binned
      FROM documents d JOIN pages p ON p.document_id = d.id LEFT JOIN project_folders f ON f.id = d.folder_id
      WHERE d.id = ${id}::uuid`)
  )
  return { name: row.filename, folder: row.folder_id, parent: row.parent_document_id, binned: row.binned }
}

const everywhere = async (): Promise<Record<string, Lies>> =>
  Object.fromEntries(await Promise.all(Object.entries(page).map(async ([name, id]) => [name, await lies(id)] as const)))
const binnedPages = async (): Promise<string[]> => Object.entries(await everywhere()).flatMap(([name, { binned }]) => (binned ? [name] : [])).sort()
const holderFolders = async (): Promise<string[]> => ids(await inOrg(() => db.execute<{ id: string }>(sql`SELECT id FROM project_folders WHERE project_id = ${projectId}::uuid`))).filter((id) => id !== folder.contracts)

describe('the subpage bin suite is not silently skipped in CI', () => {
  it('has a database to run against', () => {
    if (!process.env.RLS_SUITE_REQUIRED) return
    expect(url, 'TEST_DATABASE_URL is unset while RLS_SUITE_REQUIRED is set').toBeTruthy()
  })
})

describe.skipIf(!url)('a page deleted with the pages inside it', () => {
  beforeAll(async () => {
    await openBinFixtures()
    documentBin = inTenant(await import('./document-bin'))
    pageRows = inTenant(await import('@/lib/pages/repository'))
    runJob = await import('./document-bin-runs/job')
    runs = inTenant(await import('./document-bin-runs/service'))
  })

  beforeEach(async () => {
    await wipe()
    vi.mocked(declaration.declareDocuments).mockReset().mockResolvedValue([])
    folder.contracts = await insertFolder('Verträge', null, 'Verträge', [
      [GF, 'write'],
      [BH, 'read'],
    ])
    const restricted = restrictedCollectionName(COLLECTION, folder.contracts)
    page.shelf = await insertPage('Sammlung.md', null)
    page.manual = await insertPage('Handbuch.md', page.shelf)
    page.baths = await insertPage('Bäder.md', page.manual)
    page.tiles = await insertPage('Fliesen.md', page.baths)
    page.roof = await insertPage('Dach.md', page.manual)
    page.fees = await insertPage('Honorar.md', page.manual, folder.contracts, restricted)
    page.extra = await insertPage('Nachtrag.md', page.fees, folder.contracts, restricted)
  })

  afterAll(closeBinFixtures)

  it('takes them along at every depth as one entry, and restores exactly them to where they lay', async () => {
    const before = await everywhere()
    const result = await documentBin.moveDocumentToBin(gf, page.manual)

    expect(result).toMatchObject({ documentId: page.manual, subpages: 5, stayed: [] })
    expect(await binnedPages()).toEqual(['baths', 'extra', 'fees', 'manual', 'roof', 'tiles'])
    expect(declaredIds()).toEqual(expect.arrayContaining([page.manual, page.baths, page.tiles, page.roof, page.fees, page.extra]))
    const { entries } = await bin.listFolderBin(gf, projectShelf(projectId))
    expect(entries).toEqual([expect.objectContaining({ document: expect.objectContaining({ id: page.manual, name: 'Handbuch.md' }), subpages: 5 })])

    await expect(documentBin.restoreDocumentFromBin(gf, page.manual)).resolves.toMatchObject({ documentId: page.manual, folderId: null, subpages: 5 })
    expect(await everywhere()).toEqual(before)
    expect(await holderFolders()).toEqual([])
    expect((await queueRow(result.binEntryId))[0]?.status).toBe('restored')
  })

  it('leaves what the person may not delete, with what lies in it, one level up, and names it', async () => {
    const result = await documentBin.moveDocumentToBin(bh, page.manual)

    expect(result).toMatchObject({ subpages: 3, stayed: [{ id: page.fees, title: 'Honorar' }] })
    expect(await binnedPages()).toEqual(['baths', 'manual', 'roof', 'tiles'])
    expect(await lies(page.fees)).toMatchObject({ parent: page.shelf, folder: folder.contracts })
    expect(await lies(page.extra)).toMatchObject({ parent: page.fees, folder: folder.contracts })

    await documentBin.restoreDocumentFromBin(bh, page.manual)
    expect(await lies(page.fees)).toMatchObject({ parent: page.manual })
  })

  it('says nothing about a page the person cannot see, and lets it stay', async () => {
    const result = await documentBin.moveDocumentToBin(pl, page.manual)
    expect(result).toMatchObject({ subpages: 3, stayed: [] })
    expect(JSON.stringify(result)).not.toContain('Honorar')
    expect(await lies(page.fees)).toMatchObject({ binned: false, parent: page.shelf })
  })

  it('leaves a page under a legal hold where it is', async () => {
    await hold('document', page.roof)
    const result = await documentBin.moveDocumentToBin(gf, page.manual)
    expect(result.stayed).toEqual([{ id: page.roof, title: 'Dach' }])
    expect(await lies(page.roof)).toMatchObject({ binned: false, parent: page.shelf })
  })

  it('leaves a page that went to the bin earlier in its own entry, and the restore does not bring it back', async () => {
    const earlier = await documentBin.moveDocumentToBin(gf, page.roof)
    const later = await documentBin.moveDocumentToBin(gf, page.manual)
    expect(later.subpages).toBe(4)

    await documentBin.restoreDocumentFromBin(gf, page.manual)
    expect(await binnedPages()).toEqual(['roof'])
    expect((await queueRow(earlier.binEntryId))[0]?.status).toBe('pending')

    await documentBin.restoreDocumentFromBin(gf, page.roof)
    expect(await lies(page.roof)).toMatchObject({ binned: false, parent: page.manual })
  })

  it('restores beside a namesake, to the root where the folder is gone, and leaves a page moved since where it was moved', async () => {
    await documentBin.moveDocumentToBin(bh, page.manual)
    const namesake = await insertPage('Dach.md', null)
    await pageRows.arrangePageIn({ documentId: page.fees, organizationId: ORG, editedBy: USER }, { parentDocumentId: namesake })
    await documentBin.restoreDocumentFromBin(bh, page.manual)

    expect((await lies(page.roof)).name).toBe('Dach 2.md')
    expect(await lies(namesake)).toMatchObject({ name: 'Dach.md' })
    expect(await lies(page.fees)).toMatchObject({ parent: namesake })

    const open = await insertFolder('Pläne', null, 'Pläne', null)
    const plan = await insertPage('Grundriss.md', page.shelf, open)
    const note = await insertPage('Notiz.md', plan, open)
    await documentBin.moveDocumentToBin(gf, plan)
    await bin.moveFolderToBin(gf, { shelf: projectShelf(projectId), folderId: open })
    await documentBin.restoreDocumentFromBin(gf, plan)
    expect(await lies(note)).toMatchObject({ binned: false, folder: null, parent: plan })
  })

  describe('of which one lay in a folder with its own list, and that folder is gone too', () => {
    const inBin = (folderId: string) => bin.moveFolderToBin(gf, { shelf: projectShelf(projectId), folderId })
    const mayRead = async (session: AuthorizedSession, id: string): Promise<boolean> => access.isFolderVisibleTo(session, projectId, (await lies(id)).folder)

    it('is restored after that folder, and never to where more people read it', async () => {
      await documentBin.moveDocumentToBin(gf, page.manual)
      await inBin(folder.contracts)

      await expect(documentBin.restoreDocumentFromBin(gf, page.manual)).rejects.toMatchObject({
        status: 409,
        details: { reason: 'restore-folder-first', folderId: folder.contracts, folderName: 'Verträge' },
      })
      expect(await binnedPages()).toHaveLength(6)

      await bin.restoreFolderFromBin(gf, { shelf: projectShelf(projectId), folderId: folder.contracts })
      await documentBin.restoreDocumentFromBin(gf, page.manual)
      expect(await lies(page.fees)).toMatchObject({ binned: false, folder: folder.contracts })
      expect(await mayRead(pl, page.fees)).toBe(false)
    })

    it.each(['a page', 'a folder'])('holds for %s that lay in it and is restored alone', async (what) => {
      const inside = await insertFolder('Alt', folder.contracts, 'Verträge/Alt', null)
      const restore = what === 'a page' ? () => documentBin.restoreDocumentFromBin(gf, page.extra) : () => bin.restoreFolderFromBin(gf, { shelf: projectShelf(projectId), folderId: inside })
      await (what === 'a page' ? documentBin.moveDocumentToBin(gf, page.extra) : inBin(inside))
      await inBin(folder.contracts)

      await expect(restore()).rejects.toMatchObject({ status: 409, details: { reason: 'restore-folder-first', folderId: folder.contracts } })
      await bin.restoreFolderFromBin(gf, { shelf: projectShelf(projectId), folderId: folder.contracts })
      await expect(restore()).resolves.toMatchObject({ restoredTo: 'original' })
    })

    it('comes back by somebody who sees every folder, into a closed folder of its name, once that folder is deleted for good', async () => {
      await documentBin.moveDocumentToBin(gf, page.manual)
      await inBin(folder.contracts)
      await bin.purgeFolderFromBinNow(manager, { shelf: projectShelf(projectId), folderId: folder.contracts })

      await expect(documentBin.restoreDocumentFromBin(gf, page.manual)).rejects.toMatchObject({
        status: 409,
        details: { reason: 'folder-list-deleted', folderId: folder.contracts, folderName: 'Verträge' },
      })
      expect(await binnedPages()).toHaveLength(6)

      await insertFolder('Verträge', null, 'Verträge', null)
      await documentBin.restoreDocumentFromBin(administrator, page.manual)
      expect(await binnedPages()).toEqual([])
      expect(await lies(page.manual)).toMatchObject({ folder: null })
      expect(await lies(page.extra)).toMatchObject({ folder: (await lies(page.fees)).folder })
      expect(await folderState(String((await lies(page.fees)).folder))).toMatchObject({ path: 'Verträge (2)', deleted_at: null })
      expect(await Promise.all([pl, bh, gf, administrator].map((session) => mayRead(session, page.fees)))).toEqual([false, false, false, true])
    })
  })

  it('is refused for a page inside it, naming the page to restore', async () => {
    await documentBin.moveDocumentToBin(gf, page.manual)
    await expect(documentBin.restoreDocumentFromBin(gf, page.tiles)).rejects.toMatchObject({
      status: 409,
      details: { reason: 'binned-with-page', documentId: page.manual },
    })
    expect(await binnedPages()).toContain('tiles')
  })

  it('is restored by no one who may not write where one of the pages lay', async () => {
    await documentBin.moveDocumentToBin(gf, page.manual)
    await expect(documentBin.restoreDocumentFromBin(bh, page.manual)).rejects.toMatchObject({ status: 403 })
    expect(await binnedPages()).toHaveLength(6)
  })

  it('happens whole or not at all', async () => {
    const before = await everywhere()
    vi.mocked(declaration.declareDocuments).mockResolvedValueOnce([]).mockRejectedValueOnce(new Error('file service down'))
    await expect(documentBin.moveDocumentToBin(gf, page.manual)).rejects.toMatchObject({ status: 502 })
    expect(await everywhere()).toEqual(before)
    expect(await holderFolders()).toEqual([])
  })

  it('is told to whoever has one of the pages open, on the way there and back', async () => {
    const told = (state: string) =>
      vi.mocked(publish).mock.calls.flatMap(([topic, event]) => ((event as { kind?: string; state?: string }).kind === 'bin.changed' && (event as { state: string }).state === state ? [[topic, (event as { documentId: string | null }).documentId]] : []))
    const everyPage = ['manual', 'baths', 'tiles', 'roof', 'fees', 'extra'].map((name) => `rt:doc:${page[name]}`).sort()
    vi.mocked(publish).mockClear()
    await documentBin.moveDocumentToBin(gf, page.manual)
    await vi.waitFor(() => expect(told('binned').map(([topic]) => topic).sort()).toEqual(everyPage))
    expect(new Set(told('binned').map(([, documentId]) => documentId))).toEqual(new Set([page.manual]))
    await documentBin.restoreDocumentFromBin(gf, page.manual)
    await vi.waitFor(() => expect(told('restored').map(([topic]) => topic).sort()).toEqual(everyPage))
  })

  it('needs the right to write on the page itself', async () => {
    await expect(documentBin.moveDocumentToBin(reader, page.manual)).rejects.toMatchObject({ status: 404 })
    expect(await binnedPages()).toEqual([])
  })

  it('never reaches a page of another organization that names this one its parent', async () => {
    const elsewhere = `${ORG}_other`
    const [foreign] = ids(
      await withPlatformAccess('test seed: a page elsewhere', async () => {
        await db.execute(sql`INSERT INTO organizations (workos_organization_id, display_name) VALUES (${elsewhere}, ${elsewhere}) ON CONFLICT DO NOTHING`)
        const made = await db.execute<{ id: string }>(sql`
          INSERT INTO documents (organization_id, created_by, filename, file_id, collection_name, content_type, status, scope)
          VALUES (${elsewhere}, ${USER}, 'Fremd.md', gen_random_uuid(), ${COLLECTION}, 'text/markdown', 'completed', 'office_shelf') RETURNING id`)
        await db.execute(sql`INSERT INTO pages (document_id, organization_id, parent_document_id, edited_by) VALUES (${String([...made][0].id)}::uuid, ${elsewhere}, ${page.manual}::uuid, ${USER})`)
        return made
      })
    )
    try {
      await expect(documentBin.moveDocumentToBin(gf, page.manual)).resolves.toMatchObject({ subpages: 5 })
      const [row] = await withPlatformAccess('test: read it back', () => db.execute<{ folder_id: string | null }>(sql`SELECT folder_id FROM documents WHERE id = ${foreign}::uuid`))
      expect(row.folder_id).toBeNull()
    } finally {
      await withPlatformAccess('test: clean up elsewhere', async () => {
        await db.execute(sql`DELETE FROM documents WHERE organization_id = ${elsewhere}`)
        await db.execute(sql`DELETE FROM organizations WHERE workos_organization_id = ${elsewhere}`)
      })
    }
  })

  it('is erased whole, and not while a hold covers one of the pages', async () => {
    const { binEntryId } = await documentBin.moveDocumentToBin(gf, page.manual)
    await makeDue(binEntryId)
    await hold('document', page.extra)
    await expect(bin.purgeFolderFromBinNow(manager, { shelf: projectShelf(projectId), folderId: binEntryId })).rejects.toMatchObject({ status: 409 })
    expect(await binnedPages()).toHaveLength(6)
    await releaseHolds()
    expect(await claimable()).toContain(binEntryId)
    await bin.purgeFolderFromBinNow(manager, { shelf: projectShelf(projectId), folderId: binEntryId })
    expect(ids(await inOrg(() => db.execute<{ id: string }>(sql`SELECT id FROM documents WHERE organization_id = ${ORG}`)))).toEqual([page.shelf])
    expect((await folderState(binEntryId))?.purged_at).not.toBeNull()
  })

  it('leaves the pages inside a page that is replaced by another', async () => {
    const other = await insertPage('Leitfaden.md', null)
    await documentBin.moveDocumentToBin(gf, page.manual, undefined, { leaveSubpages: { replacedBy: other } })
    expect(await binnedPages()).toEqual(['manual'])
    expect(await lies(page.baths)).toMatchObject({ parent: other })
    expect(await lies(page.fees)).toMatchObject({ parent: other })
  })

  it('counts a page as deleted that went along with its parent of the same selection, and undoes both', async () => {
    const run = await runs.startDocumentBinRun(gf, { documentIds: [page.baths, page.manual, page.tiles, page.roof], folderIds: [] })
    const work = { runId: run.id, requester: {} } as never
    while (!(await inOrg(() => runJob.runBinDocumentsSlice(gf, work))).done);
    const binned = await runs.getDocumentBinRun(gf, run.id)
    expect(binned).toMatchObject({ status: 'binned', refused: [], subpages: 2 })
    expect([...binned.binned].sort()).toEqual([page.baths, page.manual, page.tiles, page.roof].sort())

    await runs.restoreDocumentBinRun(gf, run.id)
    while (!(await inOrg(() => runJob.runRestoreBinnedDocumentsSlice(gf, work))).done);
    expect(await runs.getDocumentBinRun(gf, run.id)).toMatchObject({ status: 'restored', restoreFailed: [] })
    expect(await binnedPages()).toEqual([])
  })
})
