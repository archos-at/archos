/**
 * @vitest-environment node
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { sql } from 'drizzle-orm'
import { restrictedCollectionName } from '@/lib/authz/folder-access-rule'
import {
  COLLECTION,
  ORG,
  access,
  admin,
  bh,
  bin,
  closeBinFixtures,
  declaration,
  db,
  doc,
  documentRow,
  folder,
  folderState,
  gf,
  inOrg,
  insertDocument,
  insertFolder,
  manager,
  openBinFixtures,
  pl,
  projectId,
  queueRow,
  seed,
  setting,
  url,
  visibleDocumentNames,
  wipe,
  withPlatformAccess,
} from './folder-bin.fixtures'
import { projectShelf } from '@/lib/documents/shelf'

vi.mock('@/lib/files/declaration', () => ({ declareDocuments: vi.fn(async () => []) }))
vi.mock('@/lib/audit/service', () => ({ recordAuditEvent: vi.fn(async () => undefined) }))
vi.mock('@/lib/sharing/directory', () => ({ loadOrganizationDirectory: vi.fn(async () => new Map()) }))
const projectState = vi.hoisted(() => ({ closed: false }))
vi.mock('@/lib/authz/projects', async () => {
  const { NotFoundError } = await import('@/lib/api/errors')
  const { keptWhenClosed, projectClosedError } = await import('@/lib/projects/project-status')
  return {
    requireProjectAccess: vi.fn(
      async (
        session: { permissions: string[] },
        _projectId: string,
        needed: string | readonly string[],
        options: { evenWhenClosed?: boolean } = {}
      ) => {
        const asked = (Array.isArray(needed) ? needed : [needed]) as Parameters<typeof keptWhenClosed>[0]
        const readOnly = projectState.closed && !options.evenWhenClosed
        const wanted = readOnly ? keptWhenClosed(asked) : asked
        if (wanted.length === 0) throw projectClosedError()
        const closed = projectState.closed
        if (session.permissions.includes('org:projects:administer')) return { role: 'project-admin', closed, readsBecauseClosed: false }
        if (!wanted.some((permission) => session.permissions.includes(permission))) throw new NotFoundError()
        return { role: session.permissions.includes('project:manage') ? 'project-admin' : 'project-editor', closed, readsBecauseClosed: false }
      }
    ),
  }
})
vi.mock('@/lib/auth/membership-roles', () => ({ resolveMembershipRoles: vi.fn(async () => null) }))
vi.mock('@/lib/authz/folder-roles', async () => {
  const { levelsOf } = await import('@/lib/projects/folder-bin.fixtures')
  return { heldFolderLevels: vi.fn(async (_org: string, membershipId: string) => levelsOf(membershipId)) }
})

describe.skipIf(!url)('the Papierkorb against live Postgres (migration 0115)', () => {
  beforeAll(openBinFixtures)

  beforeEach(async () => {
    await wipe()
    await seed()
    await setting.saveDeletedFolderContentPolicy(admin, 'unchanged', new Request('http://test'))
    vi.mocked(declaration.declareDocuments).mockReset().mockResolvedValue([])
  })

  afterAll(closeBinFixtures)

  describe('restoring', () => {
    it('brings the folder back with exactly the access it had, and declares its documents again where they are', async () => {
      const before = await Promise.all([gf, bh, pl].map((session) => visibleDocumentNames(session)))
      await bin.moveFolderToBin(gf, { shelf: projectShelf(projectId), folderId: folder.admin })
      expect(await visibleDocumentNames(bh)).toEqual(['Archiv.pdf', 'Lageplan.pdf', 'Plan.pdf'])

      const restored = await bin.restoreFolderFromBin(gf, { shelf: projectShelf(projectId), folderId: folder.admin })
      expect(restored).toMatchObject({ restoredTo: 'original', folders: 3, documents: 3 })
      expect(await Promise.all([gf, bh, pl].map((session) => visibleDocumentNames(session)))).toEqual(before)
      expect(await access.getHiddenFolderIds(pl, projectId)).toEqual(expect.arrayContaining([folder.contracts, folder.old]))
      expect(await access.canWriteFolder(bh, projectId, folder.contracts)).toBe(false)
      expect(await access.canWriteFolder(gf, projectId, folder.contracts)).toBe(true)
      expect(vi.mocked(declaration.declareDocuments).mock.calls.at(-1)?.[1].slice().sort()).toEqual(
        [doc.protokoll, doc.contract, doc.old].sort()
      )
      expect((await documentRow(doc.contract)).collection_name).toBe(restrictedCollectionName(COLLECTION, folder.contracts))
      expect((await documentRow(doc.protokoll)).collection_name).toBe(COLLECTION)
      expect((await queueRow(folder.admin))[0]?.status).toBe('restored')
    })

    it('declares them after the rows say the folder is back, and asks for no read again', async () => {
      await bin.moveFolderToBin(pl, { shelf: projectShelf(projectId), folderId: folder.plans })
      const backAtDeclare: unknown[] = []
      vi.mocked(declaration.declareDocuments).mockReset().mockImplementation(async () => {
        backAtDeclare.push((await folderState(folder.plans))?.deleted_at)
        return []
      })

      await bin.restoreFolderFromBin(pl, { shelf: projectShelf(projectId), folderId: folder.plans })

      expect(backAtDeclare).toEqual([null])
      expect(vi.mocked(declaration.declareDocuments).mock.calls).toEqual([[ORG, expect.arrayContaining([doc.plan, doc.officeShelf]), {}]])
    })

    it('does not restore a folder outside the restriction it lay under: the folder that went with it comes first', async () => {
      await bin.moveFolderToBin(gf, { shelf: projectShelf(projectId), folderId: folder.old })
      await bin.moveFolderToBin(gf, { shelf: projectShelf(projectId), folderId: folder.admin })
      const restoreOld = () => bin.restoreFolderFromBin(gf, { shelf: projectShelf(projectId), folderId: folder.old })

      await expect(restoreOld()).rejects.toMatchObject({
        status: 409,
        details: { reason: 'restore-folder-first', folderId: folder.admin, folderName: 'Verwaltung' },
      })
      expect((await queueRow(folder.old))[0]?.status).toBe('pending')

      await bin.restoreFolderFromBin(gf, { shelf: projectShelf(projectId), folderId: folder.admin })
      expect((await restoreOld()).restoredTo).toBe('original')
      expect((await documentRow(doc.old)).collection_name).toBe(restrictedCollectionName(COLLECTION, folder.contracts))
    })

    it('restores even when the file service was not told: the rows are the durable ones', async () => {
      await bin.moveFolderToBin(pl, { shelf: projectShelf(projectId), folderId: folder.plans })
      vi.mocked(declaration.declareDocuments).mockReset().mockRejectedValue(new Error('files: 503'))
      const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined)

      const restored = await bin.restoreFolderFromBin(pl, { shelf: projectShelf(projectId), folderId: folder.plans })

      quiet.mockRestore()
      expect(restored).toMatchObject({ restoredTo: 'original', documents: 2 })
      expect((await folderState(folder.plans))?.deleted_at).toBeNull()
    })

    it("counts a colleague's held upload only for the people who may see it (ADR-0086)", async () => {
      await inOrg(() =>
        db.execute(sql`
          INSERT INTO documents (organization_id, created_by, filename, file_id, collection_name, status, scope, project_id, folder_id)
          VALUES (${ORG}, 'user_colleague', 'Lohnzettel.pdf', gen_random_uuid(), ${COLLECTION}, 'processing', 'project', ${projectId}::uuid, ${folder.admin}::uuid)
        `)
      )
      await bin.moveFolderToBin(gf, { shelf: projectShelf(projectId), folderId: folder.admin })
      const countFor = async (session: typeof gf) =>
        (await bin.listFolderBin(session, projectShelf(projectId))).entries.find((entry) => entry.folderId === folder.admin)?.documents
      expect(await countFor(gf)).toBe(3)
      expect(await countFor(manager)).toBe(4)
    })

    it('leaves every status as it was: a quarantined document stays quarantined, a read one stays read', async () => {
      const quarantined = await insertDocument('Gesperrt.pdf', folder.officeShelf)
      await inOrg(() => db.execute(sql`UPDATE documents SET status = 'quarantined' WHERE id = ${quarantined}::uuid`))
      await bin.moveFolderToBin(pl, { shelf: projectShelf(projectId), folderId: folder.plans })
      await bin.restoreFolderFromBin(pl, { shelf: projectShelf(projectId), folderId: folder.plans })

      for (const id of [doc.plan, doc.officeShelf]) expect((await documentRow(id)).status).toBe('completed')
      expect((await documentRow(quarantined)).status).toBe('quarantined')
      const queued = await withPlatformAccess('test: read the job queue', () =>
        db.execute<{ kind: string }>(sql`SELECT kind FROM bff_job_queue WHERE lane = ${ORG}`)
      )
      expect(Array.from(queued)).toEqual([])
    })

    it('needs write on the deleted folder: a reader sees the entry but may not restore it', async () => {
      await bin.moveFolderToBin(gf, { shelf: projectShelf(projectId), folderId: folder.contracts })
      const listing = await bin.listFolderBin(bh, projectShelf(projectId))
      expect(listing.entries.map((entry) => [entry.name, entry.canRestore])).toEqual([['Verträge', false]])
      await expect(bin.restoreFolderFromBin(bh, { shelf: projectShelf(projectId), folderId: folder.contracts })).rejects.toMatchObject({ status: 403 })
      expect((await bin.listFolderBin(pl, projectShelf(projectId))).entries).toEqual([])
      await expect(bin.restoreFolderFromBin(pl, { shelf: projectShelf(projectId), folderId: folder.contracts })).rejects.toMatchObject({ status: 404 })
    })

    it('in a closed project the manager restores, and nobody else does (ADR-0090)', async () => {
      await bin.moveFolderToBin(gf, { shelf: projectShelf(projectId), folderId: folder.contracts })
      projectState.closed = true
      try {
        expect((await bin.listFolderBin(gf, projectShelf(projectId))).entries.map((entry) => entry.canRestore)).toEqual([false])
        await expect(bin.restoreFolderFromBin(gf, { shelf: projectShelf(projectId), folderId: folder.contracts })).rejects.toMatchObject({ status: 403 })
        expect((await bin.listFolderBin(manager, projectShelf(projectId))).entries.map((entry) => entry.canRestore)).toEqual([true])
        const restored = await bin.restoreFolderFromBin(manager, { shelf: projectShelf(projectId), folderId: folder.contracts })
        expect(restored.restoredTo).toBe('original')
        expect((await folderState(folder.contracts))?.deleted_at).toBeNull()
      } finally {
        projectState.closed = false
      }
    })

    it('restores to the project root, and says so, when the parent is gone', async () => {
      await bin.moveFolderToBin(pl, { shelf: projectShelf(projectId), folderId: folder.officeShelf })
      await bin.moveFolderToBin(pl, { shelf: projectShelf(projectId), folderId: folder.plans })
      const restored = await bin.restoreFolderFromBin(pl, { shelf: projectShelf(projectId), folderId: folder.officeShelf })
      expect(restored.restoredTo).toBe('root')
      expect(await folderState(folder.officeShelf)).toMatchObject({ deleted_at: null, parent_id: null, path: 'Archiv' })
      expect(await visibleDocumentNames(pl)).toContain('Archiv.pdf')
    })

    it('takes the subfolders along when the folder comes back in another place', async () => {
      const pathBefore = String((await folderState(folder.old))?.path)
      const parentPath = String((await folderState(folder.contracts))?.path)
      await bin.moveFolderToBin(gf, { shelf: projectShelf(projectId), folderId: folder.contracts })
      await bin.moveFolderToBin(gf, { shelf: projectShelf(projectId), folderId: folder.admin })

      const restored = await bin.restoreFolderFromBin(gf, { shelf: projectShelf(projectId), folderId: folder.contracts })

      expect(restored.restoredTo).toBe('root')
      const root = String((await folderState(folder.contracts))?.path)
      expect(root).not.toBe(parentPath)
      expect(await folderState(folder.old)).toMatchObject({ deleted_at: null, path: `${root}${pathBefore.slice(parentPath.length)}` })
    })

    it('refuses while a living sibling holds the name, and changes nothing', async () => {
      await bin.moveFolderToBin(pl, { shelf: projectShelf(projectId), folderId: folder.plans })
      await insertFolder('Pläne', null, 'Pläne', null)
      await expect(bin.restoreFolderFromBin(pl, { shelf: projectShelf(projectId), folderId: folder.plans })).rejects.toMatchObject({
        status: 409,
        details: { reason: bin.FOLDER_NAME_TAKEN_REASON },
      })
      expect((await folderState(folder.plans))?.deleted_at).not.toBeNull()
      expect((await queueRow(folder.plans))[0]?.status).toBe('pending')
    })
  })
})
