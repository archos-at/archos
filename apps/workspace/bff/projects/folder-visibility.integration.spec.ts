/**
 * @vitest-environment node
 *
 * The project overview and the document-role bindings against a REAL Postgres
 * (ADR-0087), through the restricted runtime role:
 *
 *   TEST_DATABASE_URL=postgres://app_rw@host:port/app \
 *     npx vitest run bff/projects/folder-visibility.integration.spec.ts
 *
 * Each reads `documents` beside the listing repository: the overview's recent
 * list and its counts, the projects grid's number, and a binding's filename in
 * the roles route and in every member's agent prompt. The unit specs prove the hidden
 * folders are passed on; this proves the SQL that receives them leaves the
 * documents out.
 */

import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { REVIEWER_READER } from '@/lib/documents/document-reader'


const url = process.env.TEST_DATABASE_URL
const ORG = `org_folder_vis_${Date.now()}`
const USER = 'user_folder_vis'
const COLLECTION = `proj_folder_vis_${Date.now()}`

describe.skipIf(!url)('restricted folders in the overview and the role bindings', () => {
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let access: typeof import('@/lib/authz/folder-access')
  let overview: typeof import('./overview-query')
  let roles: typeof import('@/lib/document-roles/repository')
  let documentsRepository: typeof import('@/lib/documents/repository')
  let projectId: string
  const folder = { admin: '', contracts: '' }
  const doc: Record<string, string> = {}

  const inTenant = <T>(run: () => Promise<T>): Promise<T> => withTenant({ organizationId: ORG, userId: USER }, run)
  const firstId = (rows: Iterable<{ id: string }>): string => String(Array.from(rows)[0]?.id)

  async function insertFolder(name: string, parentId: string | null, path: string, restricted: boolean) {
    return firstId(
      await inTenant(() =>
        db.execute<{ id: string }>(sql`
          INSERT INTO project_folders (organization_id, project_id, parent_id, name, path, access_mode, access_changed_by, access_changed_at)
          VALUES (${ORG}, ${projectId}::uuid, ${parentId}::uuid, ${name}, ${path}, ${restricted ? 'custom' : 'inherit'},
                  ${restricted ? USER : null}, ${restricted ? new Date().toISOString() : null}::timestamptz)
          RETURNING id
        `)
      )
    )
  }

  async function insertDocument(filename: string, folderId: string | null, size: number) {
    doc[filename] = firstId(
      await inTenant(() =>
        db.execute<{ id: string }>(sql`
          INSERT INTO documents
            (organization_id, created_by, filename, file_id, collection_name, status, scope, project_id, folder_id, file_size)
          VALUES
            (${ORG}, ${USER}, ${filename}, gen_random_uuid(), ${COLLECTION}, 'completed', 'project',
             ${projectId}::uuid, ${folderId}::uuid, ${size})
          RETURNING id
        `)
      )
    )
  }

  async function bindRole(filename: string, role: string) {
    await inTenant(() =>
      db.execute(sql`
        INSERT INTO document_roles (organization_id, project_id, document_id, role, created_by)
        VALUES (${ORG}, ${projectId}::uuid, ${doc[filename]}::uuid, ${role}, ${USER})
      `)
    )
  }

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    withTenant = (await import('@/lib/db/tenant-context')).withTenant
    db = (await import('@/lib/db')).getDb()
    access = await import('@/lib/authz/folder-access')
    overview = await import('./overview-query')
    roles = await import('@/lib/document-roles/repository')
    documentsRepository = await import('@/lib/documents/repository')

    projectId = firstId(
      await inTenant(() =>
        db.execute<{ id: string }>(sql`
          INSERT INTO projects (organization_id, name, created_by, collection_name)
          VALUES (${ORG}, 'Folder visibility', ${USER}, ${COLLECTION})
          RETURNING id
        `)
      )
    )
    folder.admin = await insertFolder('Verwaltung', null, 'Verwaltung', false)
    folder.contracts = await insertFolder('Verträge', folder.admin, 'Verwaltung/Verträge', true)
    await insertDocument('Lageplan.pdf', null, 100)
    await insertDocument('Protokoll.pdf', folder.admin, 200)
    await insertDocument('Honorarvertrag.pdf', folder.contracts, 4000)
    await bindRole('Lageplan.pdf', 'site_plan')
    await bindRole('Protokoll.pdf', 'protokoll')
    await bindRole('Honorarvertrag.pdf', 'vertrag')
  })

  afterAll(async () => {
    await inTenant(() => db.execute(sql`DELETE FROM document_roles WHERE organization_id = ${ORG}`))
    await inTenant(() => db.execute(sql`DELETE FROM documents WHERE organization_id = ${ORG}`))
    await inTenant(() => db.execute(sql`DELETE FROM projects WHERE organization_id = ${ORG}`))
  })

  it('finds every folder under a restriction, for a reader with no clearance', async () => {
    expect(await access.getRestrictedFolderIds(ORG, projectId)).toEqual([folder.contracts])
  })

  it('leaves a hidden folder out of the overview count, size and recent list', async () => {
    const hiddenFolderIds = await access.getRestrictedFolderIds(ORG, projectId)
    const data = await inTenant(() => overview.getProjectOverviewData(projectId, ORG, { hiddenFolderIds, reader: REVIEWER_READER }))

    expect(data?.documentCount).toBe(2)
    expect(data?.totalFileSize).toBe(300)
    expect(data?.recentDocuments.map((row) => row.filename).sort()).toEqual(['Lageplan.pdf', 'Protokoll.pdf'])

    const everything = await inTenant(() => overview.getProjectOverviewData(projectId, ORG, { hiddenFolderIds: [], reader: REVIEWER_READER }))
    expect(everything?.documentCount).toBe(3)
    expect(everything?.totalFileSize).toBe(4300)
  })

  it('counts and lists what the Ablage lists: nothing archived, nothing in a deleted folder', async () => {
    const sees = { hiddenFolderIds: [], reader: REVIEWER_READER }
    const read = () => inTenant(() => overview.getProjectOverviewData(projectId, ORG, sees))
    await inTenant(() => db.execute(sql`UPDATE documents SET lifecycle = 'archived' WHERE id = ${doc['Lageplan.pdf']}::uuid`))
    await inTenant(() => db.execute(sql`UPDATE project_folders SET deleted_at = now() WHERE id = ${folder.contracts}::uuid`))
    try {
      const data = await read()
      const ablage = await inTenant(() => documentsRepository.listProjectDocuments(projectId, ORG, sees))
      expect(ablage.map((row) => row.filename)).toEqual(['Protokoll.pdf'])
      expect(data?.recentDocuments.map((row) => row.filename)).toEqual(['Protokoll.pdf'])
      expect(data).toMatchObject({ documentCount: 1, totalFileSize: 200 })
    } finally {
      await inTenant(() => db.execute(sql`UPDATE documents SET lifecycle = 'active' WHERE organization_id = ${ORG}`))
      await inTenant(() => db.execute(sql`UPDATE project_folders SET deleted_at = NULL WHERE organization_id = ${ORG}`))
    }
  })

  it('leaves a hidden folder out of the number on the projects grid', async () => {
    const hiddenFolderIds = await access.getRestrictedFolderIds(ORG, projectId)

    const counted = await inTenant(() => documentsRepository.countDocumentsByProject(ORG, [projectId], hiddenFolderIds, REVIEWER_READER))
    expect(counted).toEqual({ [projectId]: 2 })

    const everything = await inTenant(() => documentsRepository.countDocumentsByProject(ORG, [projectId], [], REVIEWER_READER))
    expect(everything).toEqual({ [projectId]: 3 })
    expect(
      await inTenant(() => documentsRepository.countDocumentsByProject(ORG, [projectId], undefined, REVIEWER_READER))
    ).toEqual({ [projectId]: 3 })
  })

  it('lists no binding to a document in a hidden folder', async () => {
    const hiddenFolderIds = await access.getRestrictedFolderIds(ORG, projectId)
    const listed = await inTenant(() => roles.listProjectDocumentRoles(projectId, { hiddenFolderIds, documents: REVIEWER_READER }))
    expect(listed.map((row) => row.filename).sort()).toEqual(['Lageplan.pdf', 'Protokoll.pdf'])

    const all = await inTenant(() => roles.listProjectDocumentRoles(projectId, { hiddenFolderIds: [], documents: REVIEWER_READER }))
    expect(all).toHaveLength(3)
  })

  it('names only unfiled documents when no folder can be decided', async () => {
    const listed = await inTenant(() => roles.listProjectDocumentRoles(projectId, { unfiledOnly: true, documents: REVIEWER_READER }))
    expect(listed.map((row) => row.filename)).toEqual(['Lageplan.pdf'])
  })

  it('answers a hidden document like a missing one when it is to be bound', async () => {
    const hiddenFolderIds = await access.getRestrictedFolderIds(ORG, projectId)
    const reader = { hiddenFolderIds, documents: REVIEWER_READER }
    expect(await inTenant(() => roles.documentBelongsToProject(doc['Honorarvertrag.pdf'], projectId, reader))).toBe(false)
    expect(await inTenant(() => roles.documentBelongsToProject(doc['Protokoll.pdf'], projectId, reader))).toBe(true)
  })
})
