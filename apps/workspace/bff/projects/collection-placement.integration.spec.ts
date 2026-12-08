/**
 * @vitest-environment node
 *
 * Moving documents into the collection their folder puts them in (ADR-0087),
 * against a REAL Postgres through the restricted runtime role:
 *
 *   TEST_DATABASE_URL=postgres://app_rw@host:port/app \
 *     npx vitest run bff/projects/collection-placement.integration.spec.ts
 *
 * The file service is stubbed at its declaration seam; the rows are not. What
 * is proven: the row is re-pointed before the document is declared, a
 * declaration the service did not take puts the row back (and reports it), a
 * second placement moves nothing, the sweep finds the project and finishes what
 * an outage left, lifting the restriction brings the document back, and a
 * document still being read or held in quarantine moves like any other and
 * keeps its status. Then completeness: a misplaced row behind a thousand placed
 * ones is moved, every misplaced row of a project moves in one call, and the
 * sweep reaches a project beyond its first page.
 */

import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/files/declaration', () => ({ declareDocuments: vi.fn(async () => []) }))

const url = process.env.TEST_DATABASE_URL
const ORG = `org_placement_${Date.now()}`
const USER = 'user_placement'
const COLLECTION = `proj_placement_${Date.now()}`

describe.skipIf(!url)('collection placement against Postgres', () => {
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let placement: typeof import('./collection-placement')
  let sweep: typeof import('./placement-sweep')
  let declare: typeof import('@/lib/files/declaration').declareDocuments
  let restrictedCollectionName: typeof import('@/lib/authz/folder-access').restrictedCollectionName
  let projectId: string
  let folderId: string
  let documentId: string

  const inTenant = <T>(run: () => Promise<T>): Promise<T> => withTenant({ organizationId: ORG, userId: USER }, run)
  const firstId = (rows: Iterable<{ id: string }>): string => String(Array.from(rows)[0]?.id)
  const collectionOf = async (id: string): Promise<string> =>
    String(
      Array.from(
        await inTenant(() =>
          db.execute<{ c: string }>(sql`SELECT collection_name AS c FROM documents WHERE id = ${id}::uuid`)
        )
      )[0]?.c
    )
  const restrict = (list: { everyoneReads: boolean } | null) =>
    inTenant(() =>
      db.execute(sql`
        UPDATE project_folders
        SET access_mode = ${list ? 'custom' : 'inherit'},
            everyone_reads = ${list?.everyoneReads ?? false},
            access_changed_by = ${USER}, access_changed_at = now()
        WHERE id = ${folderId}::uuid
      `)
    )

  const statusOf = async (id: string): Promise<string> =>
    String(
      Array.from(
        await inTenant(() => db.execute<{ s: string }>(sql`SELECT status AS s FROM documents WHERE id = ${id}::uuid`))
      )[0]?.s
    )
  const declared = (): string[] => vi.mocked(declare).mock.calls.flatMap(([, ids]) => ids)

  const sweepUntil = async (done: () => Promise<boolean>): Promise<void> => {
    const { withPlatformAccess } = await import('@/lib/db/tenant-context')
    const restrictingProjects = Number(
      Array.from(
        await withPlatformAccess('test: count restricting projects', () =>
          db.execute<{ n: string }>(
            sql`SELECT count(DISTINCT project_id) AS n FROM project_folders WHERE access_mode = 'custom' AND deleted_at IS NULL`
          )
        )
      )[0]?.n
    )
    const laps = 2 * Math.ceil(restrictingProjects / sweep.PLACEMENT_SWEEP_PROJECTS) + 1
    for (let i = 0; i < laps && !(await done()); i++) {
      await withPlatformAccess('test: placement sweep', () => sweep.sweepCollectionPlacement())
    }
  }

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    withTenant = (await import('@/lib/db/tenant-context')).withTenant
    db = (await import('@/lib/db')).getDb()
    placement = await import('./collection-placement')
    sweep = await import('./placement-sweep')
    declare = (await import('@/lib/files/declaration')).declareDocuments
    restrictedCollectionName = (await import('@/lib/authz/folder-access')).restrictedCollectionName

    projectId = firstId(
      await inTenant(() =>
        db.execute<{ id: string }>(sql`
          INSERT INTO projects (organization_id, name, created_by, collection_name)
          VALUES (${ORG}, 'Placement', ${USER}, ${COLLECTION}) RETURNING id
        `)
      )
    )
    folderId = firstId(
      await inTenant(() =>
        db.execute<{ id: string }>(sql`
          INSERT INTO project_folders (organization_id, project_id, name, path) VALUES (${ORG}, ${projectId}::uuid, 'Honorare', 'Honorare')
          RETURNING id
        `)
      )
    )
    documentId = firstId(
      await inTenant(() =>
        db.execute<{ id: string }>(sql`
          INSERT INTO documents
            (organization_id, created_by, filename, storage_key, collection_name, status, scope, project_id, folder_id)
          VALUES (${ORG}, ${USER}, 'Honorarnote.pdf', 'k/Honorarnote.pdf', ${COLLECTION}, 'completed', 'project',
                  ${projectId}::uuid, ${folderId}::uuid)
          RETURNING id
        `)
      )
    )
  })

  beforeEach(() => {
    vi.mocked(declare).mockReset().mockResolvedValue([])
  })

  afterAll(async () => {
    await inTenant(() => db.execute(sql`DELETE FROM documents WHERE organization_id = ${ORG}`))
    await inTenant(() => db.execute(sql`DELETE FROM projects WHERE organization_id = ${ORG}`))
  })

  it('puts the row back when the file service did not take the declaration, and says so', async () => {
    await restrict({ everyoneReads: false })
    vi.mocked(declare).mockRejectedValue(new Error('files: 503'))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)

    const result = await placement.placeProjectDocuments(ORG, projectId)

    warn.mockRestore()
    expect(result).toEqual({ moved: 0, failed: [documentId] })
    expect(await collectionOf(documentId)).toBe(COLLECTION)
  })

  it('is finished by the sweep: the row first, then the declaration, and nothing is read again', async () => {
    const order: string[] = []
    vi.mocked(declare).mockImplementation(async (_org, ids) => {
      if (ids.includes(documentId)) order.push(`declared while row in ${await collectionOf(documentId)}`)
      return []
    })

    const target = restrictedCollectionName(COLLECTION, folderId)
    await sweepUntil(async () => (await collectionOf(documentId)) === target)

    expect(await collectionOf(documentId)).toBe(target)
    expect(order).toEqual([`declared while row in ${target}`])
    expect(await statusOf(documentId)).toBe('completed')
  })

  it('moves nothing the second time', async () => {
    expect(await placement.placeProjectDocuments(ORG, projectId)).toEqual({ moved: 0, failed: [] })
    expect(declare).not.toHaveBeenCalled()
  })

  it('brings the document back to the open collection when the restriction is lifted', async () => {
    await restrict(null)

    expect(await placement.placeProjectDocuments(ORG, projectId)).toEqual({ moved: 1, failed: [] })
    expect(await collectionOf(documentId)).toBe(COLLECTION)
    expect(declared()).toEqual([documentId])
  })

  it('moves nothing for a list that narrows only who writes: every member still reads, retrieval keys on read', async () => {
    await restrict({ everyoneReads: true })

    expect(await placement.placeProjectDocuments(ORG, projectId)).toEqual({ moved: 0, failed: [] })
    expect(await collectionOf(documentId)).toBe(COLLECTION)
    expect(declare).not.toHaveBeenCalled()
    await restrict(null)
  })

  it('moves a quarantined row like any other, and it stays quarantined', async () => {
    const held = firstId(
      await inTenant(() =>
        db.execute<{ id: string }>(sql`
          INSERT INTO documents
            (organization_id, created_by, filename, storage_key, collection_name, status, scope, project_id, folder_id,
             screening_outcome, content_hash, screened_hash)
          VALUES (${ORG}, ${USER}, 'Lohnliste.pdf', 'k/Lohnliste.pdf', ${COLLECTION}, 'quarantined', 'project',
                  ${projectId}::uuid, ${folderId}::uuid, 'quarantined', 'sha256:lohn', 'sha256:lohn')
          RETURNING id
        `)
      )
    )
    await restrict({ everyoneReads: false })

    const result = await placement.placeProjectDocuments(ORG, projectId)

    expect(result.failed).toEqual([])
    expect(await collectionOf(held)).toBe(restrictedCollectionName(COLLECTION, folderId))
    expect(await statusOf(held)).toBe('quarantined')
    expect(declared()).toContain(held)

    await restrict(null)
    await placement.placeProjectDocuments(ORG, projectId)
    await inTenant(() => db.execute(sql`DELETE FROM documents WHERE id = ${held}::uuid`))
  })

  describe('completeness', () => {
    const BULK = `${COLLECTION}_bulk`
    let bulkProjectId: string
    let bulkFolderId: string
    let bulkTarget: string

    const insertMisplaced = async (prefix: string, count: number, status = 'completed'): Promise<string[]> =>
      Array.from(
        await inTenant(() =>
          db.execute<{ id: string }>(sql`
            INSERT INTO documents
              (organization_id, created_by, filename, storage_key, collection_name, status, scope, project_id, folder_id)
            SELECT ${ORG}, ${USER}, ${prefix} || '-' || g || '.pdf', 'k/' || ${prefix} || '-' || g || '.pdf', ${BULK},
                   ${status}, 'project', ${bulkProjectId}::uuid, ${bulkFolderId}::uuid
            FROM generate_series(1, ${count}::int) AS g
            RETURNING id
          `)
        ),
        (row) => String(row.id)
      )

    beforeAll(async () => {
      bulkProjectId = firstId(
        await inTenant(() =>
          db.execute<{ id: string }>(sql`
            INSERT INTO projects (organization_id, name, created_by, collection_name)
            VALUES (${ORG}, 'Placement bulk', ${USER}, ${BULK}) RETURNING id
          `)
        )
      )
      bulkFolderId = firstId(
        await inTenant(() =>
          db.execute<{ id: string }>(sql`
            INSERT INTO project_folders (organization_id, project_id, name, path, access_mode, access_changed_by, access_changed_at)
            VALUES (${ORG}, ${bulkProjectId}::uuid, 'Angebote', 'Angebote', 'custom', ${USER}, now())
            RETURNING id
          `)
        )
      )
      bulkTarget = restrictedCollectionName(BULK, bulkFolderId)
    })

    it('moves a misplaced document whose id sorts after a thousand correctly placed ones', async () => {
      await inTenant(() =>
        db.execute(sql`
          INSERT INTO documents
            (organization_id, created_by, filename, storage_key, collection_name, status, scope, project_id, folder_id)
          SELECT ${ORG}, ${USER}, 'Angebot-' || g || '.pdf', 'k/Angebot-' || g || '.pdf', ${bulkTarget}, 'completed',
                 'project', ${bulkProjectId}::uuid, ${bulkFolderId}::uuid
          FROM generate_series(1, 1000) AS g
        `)
      )
      const lastId = `ffffffff-ffff-4fff-bfff-${Date.now().toString(16).padStart(12, '0').slice(-12)}`
      await inTenant(() =>
        db.execute(sql`
          INSERT INTO documents
            (id, organization_id, created_by, filename, storage_key, collection_name, status, scope, project_id, folder_id)
          VALUES (${lastId}::uuid, ${ORG}, ${USER}, 'Honorarangebot.pdf', 'k/Honorarangebot.pdf', ${BULK}, 'completed',
                  'project', ${bulkProjectId}::uuid, ${bulkFolderId}::uuid)
        `)
      )

      expect(await placement.placeProjectDocuments(ORG, bulkProjectId)).toEqual({ moved: 1, failed: [] })
      expect(await collectionOf(lastId)).toBe(bulkTarget)
    })

    it('moves every misplaced document of a project in one call, declared a page at a time', async () => {
      const count = placement.PLACEMENT_PAGE + 1
      const ids = await insertMisplaced('Nachtrag', count)

      expect(await placement.placeProjectDocuments(ORG, bulkProjectId)).toEqual({ moved: count, failed: [] })
      expect(new Set(declared())).toEqual(new Set(ids))
      expect(vi.mocked(declare).mock.calls.every(([, page]) => page.length <= placement.PLACEMENT_PAGE)).toBe(true)
      const collections = await Promise.all(ids.map((id) => collectionOf(id)))
      expect(new Set(collections)).toEqual(new Set([bulkTarget]))
    })

    it('moves a document that is still being read, and leaves its status alone', async () => {
      const [running] = await insertMisplaced('Laufend', 1, 'pending')

      expect(await placement.placeProjectDocuments(ORG, bulkProjectId)).toEqual({ moved: 1, failed: [] })
      expect(await collectionOf(String(running))).toBe(bulkTarget)
      expect(await statusOf(String(running))).toBe('pending')
    })

    it('sweeps a project beyond the first page of restricting projects', async () => {
      const count = sweep.PLACEMENT_SWEEP_PROJECTS + 1
      await inTenant(() =>
        db.execute(sql`
          INSERT INTO projects (organization_id, name, created_by, collection_name)
          SELECT ${ORG}, 'Sweep ' || g, ${USER}, ${COLLECTION} || '_sweep_' || g FROM generate_series(1, ${count}::int) AS g
        `)
      )
      await inTenant(() =>
        db.execute(sql`
          INSERT INTO project_folders (organization_id, project_id, name, path, access_mode, access_changed_by, access_changed_at)
          SELECT organization_id, id, 'Verträge', 'Verträge', 'custom', ${USER}, now()
          FROM projects WHERE organization_id = ${ORG} AND name LIKE 'Sweep %'
        `)
      )
      await inTenant(() =>
        db.execute(sql`
          INSERT INTO documents
            (organization_id, created_by, filename, storage_key, collection_name, status, scope, project_id, folder_id)
          SELECT ${ORG}, ${USER}, 'Vertrag.pdf', 'k/' || f.id || '/Vertrag.pdf', p.collection_name, 'completed', 'project',
                 p.id, f.id
          FROM project_folders f JOIN projects p ON p.id = f.project_id
          WHERE p.organization_id = ${ORG} AND p.name LIKE 'Sweep %'
        `)
      )
      const stillOpen = async (): Promise<number> =>
        Number(
          Array.from(
            await inTenant(() =>
              db.execute<{ n: string }>(sql`
                SELECT count(*) AS n FROM documents d JOIN projects p ON p.id = d.project_id
                WHERE p.organization_id = ${ORG} AND p.name LIKE 'Sweep %' AND d.collection_name = p.collection_name
              `)
            )
          )[0]?.n
        )
      expect(await stillOpen()).toBe(count)

      await sweepUntil(async () => (await stillOpen()) === 0)

      expect(await stillOpen()).toBe(0)
    })
  })
})
