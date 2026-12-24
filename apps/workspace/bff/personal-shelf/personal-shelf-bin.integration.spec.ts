/**
 * @vitest-environment node
 *
 * The Papierkorb of Meine Ablage (migration 0283) against a REAL Postgres, through
 * the restricted runtime role: the shelf bin's code over a person's own shelf,
 * and who else reads it (nobody). The backend and a document's object-store steps
 * are stubbed; the rows, the policies, the trigger and the hold predicate are real.
 *
 *   Lose.pdf                  (the owner's shelf root)
 *   Wettbewerbe/              Wettbewerb.pdf
 *     Skizzen/                Skizze.pdf
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { sql } from 'drizzle-orm'
import type { AuthorizedSession } from '@/lib/auth/types'
import { personalShelf } from '@/lib/documents/shelf'

vi.mock('@/lib/audit/service', () => ({ recordAuditEvent: vi.fn(async () => undefined) }))
vi.mock('@/lib/sharing/directory', () => ({ loadOrganizationDirectory: vi.fn(async () => new Map()) }))
vi.mock('@/lib/files/declaration', () => ({ declareDocuments: vi.fn(async () => []) }))
vi.mock('@/lib/documents/forget', () => ({
  eraseDocument: vi.fn(async (_id: string, _org: string, deleteRow: (executor?: unknown) => Promise<number>) => {
    await deleteRow()
  }),
}))
vi.mock('@/lib/collaboration/cleanup', () => ({ purgeResourceCollaboration: vi.fn(async () => undefined) }))
vi.mock('@/lib/assignments/repository', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/assignments/repository')>()),
  deleteAssignmentsForResource: vi.fn(async () => undefined),
}))
vi.mock('@/lib/organizations/deleted-folder-content', () => ({ getDeletedFolderContentPolicy: vi.fn(async () => 'unchanged') }))

const url = process.env.TEST_DATABASE_URL
const STAMP = `${Date.now()}_${process.pid}`
const ORG = `org_personal_bin_${STAMP}`
const OWNER = `user_owner_${STAMP}`
const COLLEAGUE = `user_colleague_${STAMP}`
const COLLECTION = `personal_bin_${STAMP}`

const sessionOf = (userId: string): AuthorizedSession =>
  ({
    userId,
    organizationId: ORG,
    organizationMembershipId: `om_${userId}`,
    email: `${userId}@example.test`,
    role: 'member',
    roles: ['member'],
    permissions: ['org:office_shelf:manage', 'org:projects:administer'],
  }) as unknown as AuthorizedSession

const owner = sessionOf(OWNER)
const colleague = sessionOf(COLLEAGUE)
const OWN = personalShelf(OWNER)
const folder: Record<string, string> = {}
const doc: Record<string, string> = {}

describe('the personal shelf bin suite is not silently skipped in CI', () => {
  it('has a database to run against', () => {
    if (!process.env.RLS_SUITE_REQUIRED) return
    expect(url, 'TEST_DATABASE_URL is unset while RLS_SUITE_REQUIRED is set').toBeTruthy()
  })
})

describe.skipIf(!url)('the Papierkorb of Meine Ablage against live Postgres (migration 0283)', () => {
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let withPlatformAccess: typeof import('@/lib/db/tenant-context').withPlatformAccess
  let withSystemReader: typeof import('@/lib/db/tenant-context').withSystemReader
  let bin: typeof import('@/lib/projects/folder-bin')
  let documentBin: typeof import('@/lib/projects/document-bin')
  let personalFolders: typeof import('./folder-service')
  let access: typeof import('@/lib/documents/access')
  let runs: typeof import('@/lib/projects/bin-entry-runs/service')
  let runJob: typeof import('@/lib/projects/bin-entry-runs/job')
  let forgetting: typeof import('@/lib/documents/forget')

  const as = <T>(userId: string | null, run: () => PromiseLike<T>): Promise<T> => withTenant({ organizationId: ORG, userId }, run)
  const rows = async <R>(userId: string | null, query: ReturnType<typeof sql>): Promise<R[]> =>
    [...(await as(userId, () => db.execute(query)))] as R[]

  function inTenantOf<M extends object>(userId: string, module: M): M {
    return new Proxy(module, {
      get(target, key) {
        const value: unknown = Reflect.get(target, key)
        if (typeof value !== 'function') return value
        return (...args: unknown[]) => as(userId, async () => (value as (...input: unknown[]) => unknown)(...args))
      },
    })
  }

  async function insertFolder(name: string, parentId: string | null, path: string): Promise<string> {
    const [row] = await rows<{ id: string }>(
      OWNER,
      sql`INSERT INTO project_folders (organization_id, scope, owner_user_id, parent_id, name, path)
          VALUES (${ORG}, 'personal', ${OWNER}, ${parentId}::uuid, ${name}, ${path}) RETURNING id`
    )
    return String(row.id)
  }

  async function insertDocument(filename: string, folderId: string | null): Promise<string> {
    const [row] = await rows<{ id: string }>(
      OWNER,
      sql`INSERT INTO documents (organization_id, scope, owner_user_id, created_by, filename, file_id, collection_name, status, folder_id)
          VALUES (${ORG}, 'personal', ${OWNER}, ${OWNER}, ${filename}, gen_random_uuid(), ${COLLECTION}, 'completed', ${folderId}::uuid)
          RETURNING id`
    )
    return String(row.id)
  }

  const queueRows = (userId: string | null, folderId: string) =>
    rows<{ status: string; owner_user_id: string | null; display_name: string }>(
      userId,
      sql`SELECT status, owner_user_id, display_name FROM deletion_queue WHERE entity_id = ${folderId}`
    )
  const folderRow = async (folderId: string) =>
    (await rows<{ deleted_at: string | null; purged_at: string | null; parent_id: string | null; path: string }>(
      OWNER,
      sql`SELECT deleted_at, purged_at, parent_id, path FROM project_folders WHERE id = ${folderId}::uuid`
    ))[0]

  async function wipe(): Promise<void> {
    await withPlatformAccess('test: clean up the personal bin', async () => {
      await db.execute(sql`UPDATE legal_holds SET released_at = now() WHERE organization_id = ${ORG} AND released_at IS NULL`)
      await db.execute(sql`DELETE FROM legal_holds WHERE organization_id = ${ORG}`)
      await db.execute(sql`DELETE FROM bin_entry_runs WHERE organization_id = ${ORG}`)
      await db.execute(sql`DELETE FROM deletion_queue WHERE organization_id = ${ORG}`)
      await db.execute(sql`DELETE FROM bff_job_queue WHERE lane = ${ORG}`)
      await db.execute(sql`DELETE FROM documents WHERE organization_id = ${ORG}`)
      await db.execute(sql`DELETE FROM project_folders WHERE organization_id = ${ORG}`)
    })
  }

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    const context = await import('@/lib/db/tenant-context')
    withTenant = context.withTenant
    withPlatformAccess = context.withPlatformAccess
    withSystemReader = context.withSystemReader
    db = (await import('@/lib/db')).getDb()
    bin = inTenantOf(OWNER, await import('@/lib/projects/folder-bin'))
    documentBin = inTenantOf(OWNER, await import('@/lib/projects/document-bin'))
    personalFolders = inTenantOf(OWNER, await import('./folder-service'))
    access = await import('@/lib/documents/access')
    runs = await import('@/lib/projects/bin-entry-runs/service')
    runJob = await import('@/lib/projects/bin-entry-runs/job')
    forgetting = await import('@/lib/documents/forget')
  })

  beforeEach(async () => {
    await wipe()
    vi.mocked(forgetting.eraseDocument).mockClear()
    folder.contests = await insertFolder('Wettbewerbe', null, 'Wettbewerbe')
    folder.sketches = await insertFolder('Skizzen', folder.contests, 'Wettbewerbe/Skizzen')
    doc.loose = await insertDocument('Lose.pdf', null)
    doc.contest = await insertDocument('Wettbewerb.pdf', folder.contests)
    doc.sketch = await insertDocument('Skizze.pdf', folder.sketches)
  })

  afterAll(async () => {
    if (!db) return
    await wipe()
    const { closeDb } = await import('@/lib/db')
    await closeDb()
  })

  it('bins a deleted folder with its contents, restorable for the bin’s grace period, and hides what it held', async () => {
    const before = Date.now()
    const deleted = await personalFolders.deletePersonalShelfFolder(owner, folder.contests)

    expect(deleted.result).toMatchObject({ documentsBinned: 2, foldersBinned: 2 })
    const days = (deleted.result.purgeAfter.getTime() - before) / 86_400_000
    expect(days).toBeGreaterThan(13.9)
    expect(days).toBeLessThan(14.1)
    expect(await folderRow(folder.sketches)).toMatchObject({ purged_at: null })
    expect((await folderRow(folder.sketches))?.deleted_at).not.toBeNull()
    await expect(as(OWNER, () => access.getAccessibleDocument(owner, doc.contest))).rejects.toMatchObject({ status: 404 })
    await expect(as(OWNER, () => access.getAccessibleDocument(owner, doc.loose))).resolves.toMatchObject({ id: doc.loose })

    const listing = await bin.listFolderBin(owner, OWN)
    expect(listing).toMatchObject({ canPurge: true, purgeable: 1 })
    expect(listing.entries).toEqual([expect.objectContaining({ folderId: folder.contests, documents: 2, folders: 2, canRestore: true })])
  })

  it('shows the entry to its owner alone: a colleague’s query matches no queue row, folder or run of it', async () => {
    await personalFolders.deletePersonalShelfFolder(owner, folder.contests)
    await as(OWNER, () => runs.startBinEntryRun(owner, { scope: 'personal', kind: 'purge' }))

    expect(await queueRows(OWNER, folder.contests)).toEqual([
      expect.objectContaining({ status: 'pending', owner_user_id: OWNER, display_name: 'Wettbewerbe' }),
    ])
    expect(await queueRows(COLLEAGUE, folder.contests)).toEqual([])
    expect(await queueRows(null, folder.contests)).toEqual([])
    expect(await rows(COLLEAGUE, sql`SELECT id FROM project_folders WHERE id = ${folder.contests}::uuid`)).toEqual([])
    expect(await rows(OWNER, sql`SELECT id FROM bin_entry_runs WHERE organization_id = ${ORG}`)).toHaveLength(1)
    expect(await rows(COLLEAGUE, sql`SELECT id FROM bin_entry_runs WHERE organization_id = ${ORG}`)).toEqual([])
    const asSystem = await withSystemReader(ORG, 'bin-purge', () =>
      db.execute(sql`SELECT status FROM deletion_queue WHERE entity_id = ${folder.contests}`)
    )
    expect([...asSystem]).toHaveLength(1)

    const theirs = await inTenantOf(COLLEAGUE, await import('@/lib/projects/folder-bin')).listFolderBin(colleague, personalShelf(COLLEAGUE))
    expect(theirs.entries).toEqual([])
    await expect(
      inTenantOf(COLLEAGUE, await import('@/lib/projects/folder-bin')).restoreFolderFromBin(colleague, { shelf: personalShelf(COLLEAGUE), folderId: folder.contests })
    ).rejects.toMatchObject({ status: 404 })
  })

  it('refuses filing into a binned personal folder, under the shelf’s bin lock (GFD01)', async () => {
    await personalFolders.deletePersonalShelfFolder(owner, folder.contests)
    await expect(insertDocument('Neu.pdf', folder.sketches)).rejects.toMatchObject({ cause: { code: 'GFD01' } })
  })

  it('restores a folder where it was, and one whose parent is gone at the top of the shelf', async () => {
    await bin.moveFolderToBin(owner, { shelf: OWN, folderId: folder.sketches })
    await bin.moveFolderToBin(owner, { shelf: OWN, folderId: folder.contests })
    expect(await bin.restoreFolderFromBin(owner, { shelf: OWN, folderId: folder.sketches })).toMatchObject({ restoredTo: 'root' })
    expect(await folderRow(folder.sketches)).toMatchObject({ deleted_at: null, parent_id: null, path: 'Skizzen' })
    expect(await bin.restoreFolderFromBin(owner, { shelf: OWN, folderId: folder.contests })).toMatchObject({ restoredTo: 'original' })
    expect((await queueRows(OWNER, folder.contests))[0].status).toBe('restored')
  })

  it('bins one file in a folder of its own and brings it back to the folder it came from', async () => {
    const binned = await documentBin.moveDocumentToBin(owner, doc.contest)
    const { entries } = await bin.listFolderBin(owner, OWN)
    expect(entries).toEqual([expect.objectContaining({ folderId: binned.binEntryId, document: { id: doc.contest, name: 'Wettbewerb.pdf', isPage: false } })])
    expect(await documentBin.restoreDocumentFromBin(owner, doc.contest)).toEqual({
      documentId: doc.contest,
      folderId: folder.contests,
      restoredTo: 'original',
      subpages: 0,
    })
  })

  it('bins a page with the page inside it and brings both back', async () => {
    const [manual, chapter] = [await insertDocument('Notizen.md', null), await insertDocument('Farben.md', folder.contests)]
    await rows(OWNER, sql`INSERT INTO pages (document_id, organization_id, parent_document_id, edited_by) VALUES (${manual}::uuid, ${ORG}, NULL, ${OWNER}), (${chapter}::uuid, ${ORG}, ${manual}::uuid, ${OWNER})`)
    const lies = () => rows<{ folder_id: string | null }>(OWNER, sql`SELECT folder_id FROM documents WHERE id = ${chapter}::uuid`)
    await expect(documentBin.moveDocumentToBin(owner, manual)).resolves.toMatchObject({ subpages: 1, stayed: [] })
    expect((await lies())[0].folder_id).not.toBe(folder.contests)
    await expect(documentBin.restoreDocumentFromBin(owner, manual)).resolves.toMatchObject({ folderId: null, subpages: 1 })
    expect(await lies()).toEqual([{ folder_id: folder.contests }])
  })

  it('lets the scheduled purge reach the entry only as the system reader bin-purge, and refuses it under a legal hold', async () => {
    await personalFolders.deletePersonalShelfFolder(owner, folder.contests)
    const { purgeBinnedFolder } = await import('@/lib/projects/folder-bin')

    await expect(as(null, () => purgeBinnedFolder(ORG, folder.contests))).rejects.toMatchObject({ details: { reason: 'not_in_bin' } })
    await as(OWNER, () =>
      db.execute(sql`INSERT INTO legal_holds (entity_type, entity_id, organization_id, reason, created_by)
                     VALUES ('document', ${doc.sketch}, ${ORG}, 'integration test', ${OWNER})`)
    )
    await expect(withSystemReader(ORG, 'bin-purge', () => purgeBinnedFolder(ORG, folder.contests))).rejects.toMatchObject({
      status: 409,
      details: { reason: 'legal_hold' },
    })
    expect(forgetting.eraseDocument).not.toHaveBeenCalled()
    await withPlatformAccess('test: release the hold', () =>
      db.execute(sql`UPDATE legal_holds SET released_at = now() WHERE organization_id = ${ORG}`)
    )
    await expect(withSystemReader(ORG, 'bin-purge', () => purgeBinnedFolder(ORG, folder.contests))).resolves.toMatchObject({
      status: 'purged',
      counts: { documents: 2, folders: 2 },
    })
    expect((await folderRow(folder.sketches))?.purged_at).not.toBeNull()
    expect(forgetting.eraseDocument).toHaveBeenCalledTimes(2)
    expect(await rows(OWNER, sql`SELECT id FROM documents WHERE id IN (${doc.contest}::uuid, ${doc.sketch}::uuid)`)).toEqual([])
  })

  it('empties the bin in one server run as its owner, and restores several entries together', async () => {
    await bin.moveFolderToBin(owner, { shelf: OWN, folderId: folder.contests })
    const binned = await documentBin.moveDocumentToBin(owner, doc.loose)

    const restoring = await as(OWNER, () => runs.startBinEntryRun(owner, { scope: 'personal', kind: 'restore', folderIds: [folder.contests, binned.binEntryId] }))
    expect(restoring.total).toBe(2)
    await runJob.runRestoreBinEntriesSlice(owner, { runId: restoring.id, requester: { userId: OWNER, email: '', organizationMembershipId: 'om', role: 'member', permissions: [] } })
    expect(await as(OWNER, () => runs.getBinEntryRun(owner, restoring.id))).toMatchObject({ status: 'done', refused: [] })
    expect((await folderRow(folder.contests))?.deleted_at).toBeNull()

    await bin.moveFolderToBin(owner, { shelf: OWN, folderId: folder.contests })
    const emptying = await as(OWNER, () => runs.startBinEntryRun(owner, { scope: 'personal', kind: 'purge' }))
    expect(emptying.total).toBe(1)
    await expect(as(COLLEAGUE, () => runs.getBinEntryRun(colleague, emptying.id))).rejects.toMatchObject({ status: 404 })
    await runJob.runPurgeBinEntriesSlice(owner, { runId: emptying.id, requester: { userId: OWNER, email: '', organizationMembershipId: 'om', role: 'member', permissions: [] } })
    expect(await as(OWNER, () => runs.getBinEntryRun(owner, emptying.id))).toMatchObject({ status: 'done', completed: [folder.contests] })
    expect((await folderRow(folder.contests))?.purged_at).not.toBeNull()
    expect(await bin.listFolderBin(owner, OWN)).toMatchObject({ entries: [], purgeable: 0 })
  })
})
