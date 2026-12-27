/**
 * @vitest-environment node
 *
 * One folder implementation, two shelves, against a REAL Postgres (ADR-0078).
 *
 * The unit suites pin the service against a doubled handle; this one proves the
 * claims that only a database can: the unique index really is per shelf and per
 * tenant, a rename really rewrites only its own shelf's subtree, a delete really
 * re-files documents into the parent, and the listing is ONE query that serves a
 * project and the Archiv the same row. It runs under `task db:test:rls`, through
 * the restricted runtime role:
 *
 *   bash scripts/rls-test-db.sh --only bff/documents/shelf-folders.integration.spec.ts
 */

import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { REVIEWER_READER } from '@/lib/documents/document-reader'

vi.mock('@/lib/authz/projects', () => ({ requireProjectAccess: vi.fn().mockResolvedValue(undefined) }))
vi.mock('@/lib/backend-proxy', () => ({ getBackendUrl: () => 'http://127.0.0.1:9' }))
vi.mock('@/lib/files/declaration', () => ({ declareDocuments: vi.fn(async () => []) }))

const url = process.env.TEST_DATABASE_URL
const ORG = `org_folders_${Date.now()}`
const OTHER_ORG = `org_folders_other_${Date.now()}`
const USER = 'user_folders'

describe.skipIf(!url)('shelf folders against Postgres', () => {
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let folders: typeof import('./shelf-folders')
  let shelf: typeof import('./shelf')
  let move: typeof import('./move-to-folder')
  let repo: typeof import('./repository')
  let declaration: typeof import('@/lib/files/declaration')
  let projectId: string

  const declaredIds = (): string[] => vi.mocked(declaration.declareDocuments).mock.calls.flatMap(([, ids]) => [...ids]).sort()

  const session = (organizationId = ORG) =>
    ({
      userId: USER,
      organizationId,
      role: 'member',
      permissions: ['org:office_shelf:manage'],
    }) as unknown as import('@/lib/auth/types').AuthorizedSession
  const inTenant = <T>(run: () => Promise<T>, organizationId = ORG): Promise<T> =>
    withTenant({ organizationId, userId: USER }, run)

  async function insertDocument(
    id: string,
    scope: 'project' | 'office_shelf',
    extra: { lifecycle?: 'active' | 'archived'; agent?: boolean } = {},
  ): Promise<void> {
    await inTenant(() =>
      db.execute(sql`
        INSERT INTO documents
          (id, organization_id, created_by, filename, file_id, collection_name, status, scope, project_id,
           lifecycle, authored_by, authored_by_producer, authored_by_ref, authored_by_ref_kind)
        VALUES
          (${id}, ${ORG}, ${USER}, ${id + '.pdf'}, gen_random_uuid(),
           ${scope === 'project' ? 'coll_folders' : 'archiv_' + ORG}, 'completed', ${scope},
           ${scope === 'project' ? projectId : null}::uuid, ${extra.lifecycle ?? 'active'},
           ${extra.agent ? 'agent' : 'user'}, ${extra.agent ? 'deep_research' : null},
           ${extra.agent ? 'run-1' : null}, ${extra.agent ? 'agent_run' : null})
      `),
    )
  }

  const folderOf = async (documentId: string): Promise<string | null> => {
    const rows = await inTenant(() =>
      db.execute<{ folder_id: string | null }>(sql`SELECT folder_id FROM documents WHERE id = ${documentId}`),
    )
    return Array.from(rows)[0].folder_id
  }

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    withTenant = (await import('@/lib/db/tenant-context')).withTenant
    db = (await import('@/lib/db')).getDb()
    folders = await import('./shelf-folders')
    shelf = await import('./shelf')
    move = await import('./move-to-folder')
    repo = await import('./repository')
    declaration = await import('@/lib/files/declaration')

    const rows = await inTenant(() =>
      db.execute<{ id: string }>(sql`
        INSERT INTO projects (organization_id, name, created_by, collection_name)
        VALUES (${ORG}, 'Folders', ${USER}, 'coll_folders') RETURNING id
      `),
    )
    projectId = String(Array.from(rows)[0].id)
  }, 60_000)

  afterAll(async () => {
    if (!db) return
    const { withPlatformAccess } = await import('@/lib/db/tenant-context')
    await withPlatformAccess('test teardown', async () => {
      await db.execute(sql`DELETE FROM documents WHERE organization_id IN (${ORG}, ${OTHER_ORG})`)
      await db.execute(sql`DELETE FROM project_folders WHERE organization_id IN (${ORG}, ${OTHER_ORG})`)
      await db.execute(sql`DELETE FROM projects WHERE organization_id = ${ORG}`)
    })
    const { closeDb } = await import('@/lib/db')
    await closeDb()
  })

  it('keeps one folder per name per parent on each shelf, and the same name on both', async () => {
    const officeShelf = await inTenant(() =>
      folders.createShelfFolder(session(), shelf.OFFICE_SHELF, { name: 'Normen' }),
    )
    const project = await inTenant(() =>
      folders.createShelfFolder(session(), shelf.projectShelf(projectId), { name: 'Normen' }),
    )
    const duplicate = await inTenant(() =>
      folders.createShelfFolder(session(), shelf.OFFICE_SHELF, { name: 'Normen' }),
    )
    const elsewhere = await inTenant(
      () => folders.createShelfFolder(session(OTHER_ORG), shelf.OFFICE_SHELF, { name: 'Normen' }),
      OTHER_ORG,
    )

    expect(officeShelf.ok && project.ok && elsewhere.ok).toBe(true)
    expect(duplicate).toEqual({ ok: false, error: 'A folder with this name already exists here.' })
    expect(officeShelf.ok && officeShelf.folder.projectId).toBeNull()
    expect(project.ok && project.folder.projectId).toBe(projectId)
  })

  it('lists a shelf and nothing of another shelf or tenant', async () => {
    const officeShelfRows = await inTenant(() => folders.listShelfFolders(session(), shelf.OFFICE_SHELF))
    const projectRows = await inTenant(() => folders.listShelfFolders(session(), shelf.projectShelf(projectId)))
    const otherRows = await inTenant(
      () => folders.listShelfFolders(session(OTHER_ORG), shelf.OFFICE_SHELF),
      OTHER_ORG,
    )

    expect(officeShelfRows.map((row) => row.projectId)).toEqual([null])
    expect(projectRows.map((row) => row.projectId)).toEqual([projectId])
    expect(otherRows).toHaveLength(1)
    expect(otherRows[0].id).not.toBe(officeShelfRows[0].id)
  })

  it('renames an Archiv subtree without touching a project folder of the same path', async () => {
    const root = await inTenant(() =>
      folders.createShelfFolder(session(), shelf.OFFICE_SHELF, { name: 'Pläne' }),
    )
    if (!root.ok) throw new Error(root.error)
    const child = await inTenant(() =>
      folders.createShelfFolder(session(), shelf.OFFICE_SHELF, { name: 'EG', parentId: root.folder.id }),
    )
    const projectTwin = await inTenant(() =>
      folders.createShelfFolder(session(), shelf.projectShelf(projectId), { name: 'Pläne' }),
    )
    if (!child.ok || !projectTwin.ok) throw new Error('setup')
    const filedBelow = '00000000-0000-4000-8000-0000000f0031'
    const filedInTwin = '00000000-0000-4000-8000-0000000f0032'
    await insertDocument(filedBelow, 'office_shelf')
    await insertDocument(filedInTwin, 'project')
    await inTenant(() => db.execute(sql`UPDATE documents SET folder_id = ${child.folder.id}::uuid WHERE id = ${filedBelow}`))
    await inTenant(() => db.execute(sql`UPDATE documents SET folder_id = ${projectTwin.folder.id}::uuid WHERE id = ${filedInTwin}`))
    vi.mocked(declaration.declareDocuments).mockClear()

    const renamed = await inTenant(() =>
      folders.updateShelfFolder(session(), shelf.OFFICE_SHELF, { folderId: root.folder.id, name: 'Plaene' }),
    )

    expect(renamed.ok).toBe(true)
    expect(declaredIds()).toEqual([filedBelow])
    await inTenant(() => db.execute(sql`DELETE FROM documents WHERE id IN (${filedBelow}, ${filedInTwin})`))
    const after = await inTenant(() => folders.listShelfFolders(session(), shelf.OFFICE_SHELF))
    expect(after.map((row) => row.path)).toEqual(expect.arrayContaining(['Plaene', 'Plaene/EG']))
    const projectAfter = await inTenant(() => folders.listShelfFolders(session(), shelf.projectShelf(projectId)))
    expect(projectAfter.map((row) => row.path)).toContain('Pläne')
    expect(projectAfter.map((row) => row.path)).not.toContain('Plaene')
  })

  it('refuses to move an Archiv folder into its own subfolder, and to a folder of another shelf', async () => {
    const [root] = (await inTenant(() => folders.listShelfFolders(session(), shelf.OFFICE_SHELF))).filter(
      (row) => row.path === 'Plaene',
    )
    const [child] = (await inTenant(() => folders.listShelfFolders(session(), shelf.OFFICE_SHELF))).filter(
      (row) => row.path === 'Plaene/EG',
    )
    const [projectFolder] = await inTenant(() => folders.listShelfFolders(session(), shelf.projectShelf(projectId)))

    const intoSubtree = await inTenant(() =>
      folders.updateShelfFolder(session(), shelf.OFFICE_SHELF, { folderId: root.id, parentId: child.id }),
    )
    const intoProject = await inTenant(() =>
      folders.updateShelfFolder(session(), shelf.OFFICE_SHELF, { folderId: root.id, parentId: projectFolder.id }),
    )

    expect(intoSubtree).toEqual({ ok: false, error: 'A folder cannot be moved into its own subfolder.' })
    expect(intoProject).toEqual({ ok: false, error: 'Parent folder not found.' })
  })

  it('says a sibling of the same name is in the way, for a move and for a rename, and changes nothing', async () => {
    const loose = await inTenant(() => folders.createShelfFolder(session(), shelf.OFFICE_SHELF, { name: 'EG' }))
    if (!loose.ok) throw new Error(loose.error)
    const [plans] = (await inTenant(() => folders.listShelfFolders(session(), shelf.OFFICE_SHELF))).filter(
      (row) => row.path === 'Plaene',
    )

    const moved = await inTenant(() =>
      folders.updateShelfFolder(session(), shelf.OFFICE_SHELF, { folderId: loose.folder.id, parentId: plans.id }),
    )
    const renamed = await inTenant(() =>
      folders.updateShelfFolder(session(), shelf.OFFICE_SHELF, { folderId: loose.folder.id, name: 'Normen' }),
    )

    expect(moved).toEqual({ ok: false, error: 'A folder with this name already exists here.' })
    expect(renamed).toEqual({ ok: false, error: 'A folder with this name already exists here.' })
    const after = await inTenant(() => folders.listShelfFolders(session(), shelf.OFFICE_SHELF))
    expect(after.find((row) => row.id === loose.folder.id)?.path).toBe('EG')
  })

  it('files an Archiv document, refuses a project document there, and re-files on delete', async () => {
    const officeShelfDoc = '00000000-0000-4000-8000-0000000f0001'
    const projectDoc = '00000000-0000-4000-8000-0000000f0002'
    await insertDocument(officeShelfDoc, 'office_shelf')
    await insertDocument(projectDoc, 'project')
    const all = await inTenant(() => folders.listShelfFolders(session(), shelf.OFFICE_SHELF))
    const root = all.find((row) => row.path === 'Plaene')!
    const child = all.find((row) => row.path === 'Plaene/EG')!

    const filed = await inTenant(() => move.moveDocumentToFolder({ documentId: officeShelfDoc, folderId: child.id }, session()))
    const refused = await inTenant(() =>
      move.moveDocumentToFolder({ documentId: projectDoc, folderId: child.id }, session()),
    )

    expect(filed.ok).toBe(true)
    expect(await folderOf(officeShelfDoc)).toBe(child.id)
    expect(declaredIds()).toContain(officeShelfDoc)
    expect(refused).toEqual({ ok: false, error: 'Folder not found in this project.' })
    expect(await folderOf(projectDoc)).toBeNull()

    vi.mocked(declaration.declareDocuments).mockClear()
    const deleted = await inTenant(() => folders.deleteShelfFolder(session(), shelf.OFFICE_SHELF, child.id))
    expect(deleted.ok && deleted.result).toEqual({ documentsMoved: 1, foldersMoved: 0 })
    expect(declaredIds()).toEqual([officeShelfDoc])
    expect(await folderOf(officeShelfDoc)).toBe(root.id)
    const left = await inTenant(() => db.execute(sql`SELECT id FROM project_folders WHERE id = ${child.id}`))
    expect(Array.from(left)).toHaveLength(0)

    const rootDeleted = await inTenant(() => folders.deleteShelfFolder(session(), shelf.OFFICE_SHELF, root.id))
    expect(rootDeleted.ok && rootDeleted.result).toEqual({ documentsMoved: 1, foldersMoved: 0 })
    expect(await folderOf(officeShelfDoc)).toBeNull()
    const survivors = await inTenant(() =>
      db.execute(sql`SELECT id FROM documents WHERE id = ${officeShelfDoc}`),
    )
    expect(Array.from(survivors)).toHaveLength(1)
  })

  describe('deleting a folder whose contents repeat a name one level up', () => {
    const create = async (name: string, parentId: string | null = null): Promise<string> => {
      const created = await inTenant(() => folders.createShelfFolder(session(), shelf.OFFICE_SHELF, { name, parentId }))
      if (!created.ok) throw new Error(created.error)
      return created.folder.id
    }
    const pathsOf = async (ids: readonly string[]): Promise<string[]> => {
      const rows = await inTenant(() => folders.listShelfFolders(session(), shelf.OFFICE_SHELF))
      return rows.filter((row) => ids.includes(row.id)).map((row) => row.path).sort()
    }
    const remove = (id: string) => inTenant(() => folders.deleteShelfFolder(session(), shelf.OFFICE_SHELF, id))

    it('moves a subfolder of its own name up, and keeps every subfolder below its own parent', async () => {
      const timber = await create('Holzbau')
      const sameName = await create('Holzbau', timber)
      const joints = await create('Anschlüsse', timber)
      const below = [await create('Anschlüsse', sameName), await create('Detail', joints)]
      below.push(await create('Fenster', below[0]))

      const deleted = await remove(timber)

      expect(deleted).toMatchObject({ ok: true, result: { foldersMoved: 2 } })
      expect(await pathsOf([sameName, joints, ...below])).toEqual([
        'Anschlüsse',
        'Anschlüsse/Detail',
        'Holzbau',
        'Holzbau/Anschlüsse',
        'Holzbau/Anschlüsse/Fenster',
      ])
    })

    it('says a folder of the same name is in the way, and changes nothing', async () => {
      const topic = await create('Brandschutz')
      const inside = await create('Türen', topic)
      const beside = await create('Türen')

      await expect(remove(topic)).rejects.toMatchObject({ status: 409, message: expect.stringContaining('subfolders') })

      expect(await pathsOf([topic, inside, beside])).toEqual(['Brandschutz', 'Brandschutz/Türen', 'Türen'])
    })

    it('says a file of the same name is in the way, and changes nothing', async () => {
      const topic = await create('Schallschutz')
      const [inside, beside] = ['00000000-0000-4000-8000-0000000f0041', '00000000-0000-4000-8000-0000000f0042']
      await insertDocument(inside, 'office_shelf')
      await insertDocument(beside, 'office_shelf')
      await inTenant(() => db.execute(sql`UPDATE documents SET filename = 'Richtlinie.pdf', folder_id = ${topic}::uuid WHERE id = ${inside}`))
      await inTenant(() => db.execute(sql`UPDATE documents SET filename = 'Richtlinie.pdf' WHERE id = ${beside}`))

      await expect(remove(topic)).rejects.toMatchObject({ status: 409, message: expect.stringContaining('files') })

      expect(await folderOf(inside)).toBe(topic)
      await inTenant(() => db.execute(sql`DELETE FROM documents WHERE id IN (${inside}, ${beside})`))
    })
  })

  it('serves a project and the Archiv one listing: same columns, same filters', async () => {
    await insertDocument('00000000-0000-4000-8000-0000000f0011', 'office_shelf')
    await insertDocument('00000000-0000-4000-8000-0000000f0012', 'office_shelf', { lifecycle: 'archived' })
    await insertDocument('00000000-0000-4000-8000-0000000f0013', 'office_shelf', { agent: true })
    await insertDocument('00000000-0000-4000-8000-0000000f0021', 'project')
    await insertDocument('00000000-0000-4000-8000-0000000f0022', 'project', { lifecycle: 'archived' })
    await insertDocument('00000000-0000-4000-8000-0000000f0023', 'project', { agent: true })

    const level = { sort: 'added', dir: 'desc', limit: 500 } as const
    const officeShelf = (options = {}) => repo.listDocumentLevelPage(shelf.OFFICE_SHELF, ORG, { reader: REVIEWER_READER, level, ...options })
    const project = (options = {}) => repo.listDocumentLevelPage(shelf.projectShelf(projectId), ORG, { reader: REVIEWER_READER, level, ...options })
    const ids = async (page: ReturnType<typeof officeShelf>) => (await page).rows.map((row) => row.id.slice(-2)).sort()

    expect(await ids(officeShelf())).toEqual(['01', '11', '13'])
    expect(await ids(project())).toEqual(['02', '21', '23'])
    expect(await ids(officeShelf({ includeArchived: true }))).toContain('12')
    expect(await ids(project({ includeArchived: true }))).toContain('22')
    expect(await ids(officeShelf({ authoredBy: 'agent' }))).toEqual(['13'])
    expect(await ids(project({ authoredBy: 'agent' }))).toEqual(['23'])

    const officeShelfRow = (await officeShelf()).rows[0]
    const projectRow = (await project()).rows[0]
    expect(Object.keys(officeShelfRow).sort()).toEqual(Object.keys(projectRow).sort())
    expect(Object.keys(officeShelfRow)).toEqual(
      expect.arrayContaining(['folderId', 'originPath', 'authoredBy', 'lifecycle', 'contentHash']),
    )
  })

  it('lists every document of a shelf and of an organization, archived ones too, for a declaration of them all', async () => {
    const declare = await import('./declare-repository')
    const short = (ids: string[]) => ids.map((id) => id.slice(-2))

    const ofProject = await declare.listShelfDocumentIds(shelf.projectShelf(projectId), ORG, null, 500)
    expect(short(ofProject)).toEqual(['02', '21', '22', '23'])
    expect(short(await declare.listShelfDocumentIds(shelf.projectShelf(projectId), ORG, ofProject[1], 500))).toEqual(['22', '23'])

    const ofOrganization = await declare.listOrganizationDocumentIds(ORG, null, 500)
    expect(short(ofOrganization)).toEqual(['01', '02', '11', '12', '13', '21', '22', '23'])
    expect(short(await declare.listOrganizationDocumentIds(ORG, ofOrganization[5], 2))).toEqual(['22', '23'])
    expect(await declare.listOrganizationDocumentIds(OTHER_ORG, null, 500)).toEqual([])

    expect(await declare.listOrganizationsWithDocuments()).toContain(ORG)
  })
})
