/**
 * @vitest-environment node
 *
 * The document listing's keyset pager, against a REAL Postgres.
 *
 * The unit spec pins the statement; this one proves the claim the statement
 * exists for: following `nextCursor` visits every row exactly once, in the
 * listing's order, when rows share a timestamp and when they differ by less
 * than a millisecond — the case a cursor built from a JS `Date` gets wrong.
 * It runs under `task db:test:rls`, through the restricted runtime role:
 *
 *   bash scripts/rls-test-db.sh --only bff/documents/list-page.integration.spec.ts
 */

import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { memberReader, REVIEWER_READER } from '@/lib/documents/document-reader'
import { OFFICE_SHELF, type DocumentShelf } from '@/lib/documents/shelf'


const url = process.env.TEST_DATABASE_URL
const ORG = `org_listpage_${Date.now()}`
const USER = 'user_listpage'

const CREATED_AT = [
  '2026-03-01 10:00:00.000900+00',
  '2026-03-01 10:00:00.000500+00',
  '2026-03-01 10:00:00.000500+00',
  '2026-03-01 10:00:00.000100+00',
  '2026-02-01 09:00:00+00',
  '2026-02-01 09:00:00+00',
  '2026-01-01 08:00:00.123456+00',
]

describe.skipIf(!url)('document listing pages against Postgres', () => {
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let repo: typeof import('./repository')
  let officeShelf: typeof import('@/lib/office-shelf/repository')
  let projectId: string

  const inTenant = <T>(run: () => Promise<T>): Promise<T> =>
    withTenant({ organizationId: ORG, userId: USER }, run)

  async function seed(scope: 'project' | 'office_shelf', prefix: string): Promise<void> {
    for (const [index, createdAt] of CREATED_AT.entries()) {
      const collection = scope === 'project' ? 'coll_listpage' : `archiv_${ORG}`
      await inTenant(() =>
        db.execute(sql`
          INSERT INTO documents
            (organization_id, created_by, filename, file_id, collection_name, status,
             scope, project_id, created_at)
          VALUES
            (${ORG}, ${USER}, ${`${prefix}-${index}.pdf`}, gen_random_uuid(), ${collection},
             'completed', ${scope}, ${scope === 'project' ? projectId : null}::uuid, ${createdAt}::timestamptz)
        `),
      )
    }
  }

  async function expectedIds(scope: 'project' | 'office_shelf'): Promise<string[]> {
    const rows = await inTenant(async () =>
      Array.from(
        await db.execute<{ id: string }>(sql`
          SELECT id FROM documents WHERE organization_id = ${ORG} AND scope = ${scope}
          ORDER BY created_at DESC, id ASC
        `),
      ),
    )
    return rows.map((row) => String(row.id))
  }

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    const context = await import('@/lib/db/tenant-context')
    withTenant = context.withTenant
    db = (await import('@/lib/db')).getDb()
    repo = await import('./repository')
    officeShelf = await import('@/lib/office-shelf/repository')

    const rows = await inTenant(() =>
      db.execute<{ id: string }>(sql`
        INSERT INTO projects (organization_id, name, created_by, collection_name)
        VALUES (${ORG}, 'Listing', ${USER}, 'coll_listpage')
        RETURNING id
      `),
    )
    projectId = String(Array.from(rows)[0].id)
    await seed('project', 'plan')
    await seed('office_shelf', 'norm')
  }, 60_000)

  afterAll(async () => {
    if (!db) return
    const { withPlatformAccess } = await import('@/lib/db/tenant-context')
    await withPlatformAccess('test teardown', async () => {
      await db.execute(sql`DELETE FROM documents WHERE organization_id = ${ORG}`)
      await db.execute(sql`DELETE FROM project_folders WHERE organization_id = ${ORG}`)
      await db.execute(sql`DELETE FROM projects WHERE organization_id = ${ORG}`)
    })
    const { closeDb } = await import('@/lib/db')
    await closeDb()
  })

  it('visits every project document once, in order, two rows a page', async () => {
    const seen: string[] = []
    let cursor: import('./list-cursor').DocumentListCursor | undefined
    for (let guard = 0; guard < 10; guard++) {
      const page = await repo.listProjectDocumentPage(projectId, ORG, { limit: 2, cursor, reader: REVIEWER_READER })
      seen.push(...page.rows.map((row) => row.id))
      if (!page.nextCursor) break
      cursor = page.nextCursor
    }
    expect(seen).toEqual(await expectedIds('project'))
    expect(seen).toHaveLength(CREATED_AT.length)
  })

  it('lists the documents added since a day, which begins at midnight where the office is', async () => {
    const added = async (day: string, timeZone: string) =>
      (
        await repo.listDocumentLevelPage({ kind: 'project', projectId }, ORG, {
          reader: REVIEWER_READER,
          level: { sort: 'added', dir: 'desc', limit: 20, since: { day, timeZone } },
        })
      ).rows.length
    expect(await added('2026-02-01', 'Europe/Vienna')).toBe(6)
    expect(await added('2026-02-02', 'Europe/Vienna')).toBe(4)
    expect(await added('2026-03-02', 'Europe/Vienna')).toBe(0)
    expect(await added('2026-03-02', 'Pacific/Kiritimati')).toBe(4)
  })

  it('visits every Archiv document once, in order, three rows a page', async () => {
    const seen: string[] = []
    let cursor: import('./list-cursor').DocumentLevelCursor | undefined
    for (let guard = 0; guard < 10; guard++) {
      const level = { sort: 'added', dir: 'desc', limit: 3, cursor } as const
      const page = await inTenant(() => repo.listDocumentLevelPage({ kind: 'office_shelf' }, ORG, { level, reader: REVIEWER_READER }))
      seen.push(...page.rows.map((row) => row.id))
      if (!page.nextCursor) break
      cursor = page.nextCursor
    }
    expect(seen).toEqual(await expectedIds('office_shelf'))
  })

  it('says a full last page is the last one', async () => {
    const page = await repo.listProjectDocumentPage(projectId, ORG, { limit: CREATED_AT.length, reader: REVIEWER_READER })
    expect(page.rows).toHaveLength(CREATED_AT.length)
    expect(page.nextCursor).toBeNull()
  })

  it('walks the failed documents once each, oldest first, ignoring the ones that were read', async () => {
    const statuses = ['failed', 'failed', 'uploaded', 'failed', 'completed', 'failed', 'failed']
    await inTenant(async () => {
      for (const [index, createdAt] of CREATED_AT.entries()) {
        await db.execute(sql`
          INSERT INTO documents
            (organization_id, created_by, filename, file_id, collection_name, status, scope, project_id, created_at)
          VALUES
            (${ORG}, ${USER}, ${`failedwalk-${index}.pdf`}, gen_random_uuid(), 'coll_listpage',
             ${statuses[index]}, 'project', ${projectId}::uuid, ${createdAt}::timestamptz)
        `)
      }
    })
    const expected = await inTenant(async () =>
      Array.from(
        await db.execute<{ id: string }>(sql`
          SELECT id FROM documents
          WHERE organization_id = ${ORG} AND status IN ('failed', 'uploaded')
          ORDER BY created_at ASC, id ASC
        `),
      ).map((row) => String(row.id)),
    )

    const seen: string[] = []
    let cursor: import('./list-cursor').DocumentListCursor | null = null
    for (let guard = 0; guard < 10; guard++) {
      const page: Awaited<ReturnType<typeof repo.listFailedDocumentPageInOrg>> =
        await repo.listFailedDocumentPageInOrg(ORG, { limit: 2, cursor })
      seen.push(...page.ids)
      if (!page.nextCursor) break
      cursor = page.nextCursor
    }

    expect(expected).toHaveLength(6)
    expect(seen).toEqual(expected)
  })

  it('finds an Archiv document by name whatever page it is on', async () => {
    const oldest = `norm-${CREATED_AT.length - 1}.pdf`
    const rows = await inTenant(() => officeShelf.findOfficeShelfDocumentsByFilenames(ORG, [oldest], { reader: REVIEWER_READER }))
    expect(rows.map((row) => row.filename)).toEqual([oldest])
  })

  it('leaves a hidden office shelf folder out of every read of the Ordner: the listing, a folder asked for by id, a search, the tally and the name probe', async () => {
    const filed = 'norm-2.pdf'
    const [standards] = Array.from(
      await inTenant(() =>
        db.execute<{ id: string }>(sql`
          INSERT INTO project_folders (organization_id, project_id, scope, name, path)
          VALUES (${ORG}, NULL, 'office_shelf', 'Grundlagen des Büros', 'Grundlagen des Büros')
          RETURNING id
        `),
      ),
    )
    const hidden = String(standards.id)
    const fileIn = (folderId: string | null): Promise<unknown> =>
      inTenant(() => db.execute(sql`UPDATE documents SET folder_id = ${folderId}::uuid WHERE organization_id = ${ORG} AND filename = ${filed}`))
    await fileIn(hidden)
    try {
      const filters = { hiddenFolderIds: [hidden], reader: REVIEWER_READER }
      const level = { sort: 'added', dir: 'desc', limit: 100 } as const
      const names = (rows: Array<{ filename: string }>) => rows.map((row) => row.filename)
      const read = (query: Partial<import('./list-query').DocumentLevelQuery>) =>
        inTenant(() => officeShelf.listOfficeShelfDocumentLevel(ORG, { ...filters, level: { ...level, ...query } }))

      expect(names((await read({})).rows)).toHaveLength(CREATED_AT.length - 1)
      expect(names((await read({})).rows)).not.toContain(filed)
      expect((await read({ folderId: hidden })).rows).toEqual([])
      expect((await read({ q: 'norm-2' })).rows).toEqual([])
      expect(names((await inTenant(() => officeShelf.listOfficeShelfDocumentLevel(ORG, { reader: REVIEWER_READER, level: { ...level, folderId: hidden } }))).rows)).toEqual([filed])

      const tally = await inTenant(() => repo.summarizeShelfFolders({ kind: 'office_shelf' }, ORG, filters))
      expect(tally.find((row) => row.folderId === hidden)).toBeUndefined()
      expect(tally.reduce((sum, row) => sum + row.total, 0)).toBe(CREATED_AT.length - 1)
      expect(await inTenant(() => officeShelf.findOfficeShelfDocumentsByNames(ORG, [filed], filters))).toEqual([])
    } finally {
      await fileIn(null)
      await inTenant(() => db.execute(sql`DELETE FROM project_folders WHERE id = ${hidden}::uuid`))
    }
  })

  it('probes names the way the upload matches them', async () => {
    const decomposed = 'Übersicht.pdf'.normalize('NFD')
    await inTenant(async () => {
      await db.execute(sql`UPDATE documents SET lifecycle = 'archived'
        WHERE organization_id = ${ORG} AND filename = 'plan-6.pdf'`)
      await db.execute(sql`UPDATE documents SET display_name = 'Grundriss EG.pdf'
        WHERE organization_id = ${ORG} AND filename = 'plan-5.pdf'`)
      await db.execute(sql`
        INSERT INTO documents
          (organization_id, created_by, filename, file_id, collection_name, status, scope, project_id)
        VALUES
          (${ORG}, ${USER}, ${decomposed}, gen_random_uuid(), 'coll_listpage', 'completed', 'project', ${projectId}::uuid)
      `)
      await db.execute(sql`
        INSERT INTO documents
          (organization_id, created_by, filename, file_id, collection_name, status, scope, project_id,
           authored_by, authored_by_ref, authored_by_ref_kind, authored_by_producer)
        VALUES
          (${ORG}, ${USER}, 'plan-0.pdf', gen_random_uuid(), 'coll_listpage', 'stored', 'project', ${projectId}::uuid,
           'agent', 'run-1', 'agent_run', 'report')
      `)
    })

    const rows = await repo.findProjectDocumentsByNames(projectId, ORG, [
      'plan-6.pdf',
      'PLAN-1.PDF',
      'Übersicht.pdf'.normalize('NFC'),
      'grundriss eg.pdf',
      'plan-0.pdf',
    ], { reader: REVIEWER_READER })

    const byName = Object.fromEntries(rows.map((row) => [row.filename, row]))
    expect(Object.keys(byName).sort()).toEqual(
      ['plan-0.pdf', 'plan-1.pdf', 'plan-5.pdf', 'plan-6.pdf', decomposed].sort(),
    )
    expect(byName['plan-6.pdf'].lifecycle).toBe('archived')
    expect(byName['plan-0.pdf'].authoredBy).toBe('user')
  })

  it('finds the oldest plan of a series among more than a thousand that share a word', async () => {
    const { findRevisionSeriesRows } = await import('./revision-candidates-repository')
    await inTenant(() =>
      db.execute(sql`
        INSERT INTO documents
          (organization_id, created_by, filename, file_id, collection_name, status, scope, project_id, created_at)
        SELECT ${ORG}, ${USER}, 'Seepark_' || n || '_Index_B.pdf', gen_random_uuid(), 'coll_listpage', 'completed', 'project',
               ${projectId}::uuid, '2025-01-01 10:00:00+00'::timestamptz + n * interval '1 minute'
        FROM generate_series(1, 1005) AS n
      `),
    )
    try {
      const rows = await findRevisionSeriesRows({ kind: 'project', projectId }, ORG, ['seepark'], { reader: REVIEWER_READER })
      expect(rows).toHaveLength(1005)
      expect(rows.at(-1)?.filename).toBe('Seepark_1_Index_B.pdf')
    } finally {
      await inTenant(() => db.execute(sql`DELETE FROM documents WHERE organization_id = ${ORG} AND filename LIKE 'Seepark%'`))
    }
  })

  it('finds a name with its separators typed as spaces and its umlauts spelled out, on the project and the office shelf', async () => {
    const NAMES = ['Floor_Plan_GF_Index_C.pdf', 'Protokoll-Statik.md', 'QA-deploycheck-2285.bcfzip', 'Übersicht Gebäude.pdf', 'Straßen.plan.dwg']
    await inTenant(async () => {
      for (const [index, filename] of NAMES.entries()) {
        const scope = index % 2 === 0 ? 'project' : 'office_shelf'
        await db.execute(sql`
          INSERT INTO documents
            (organization_id, created_by, filename, file_id, collection_name, status, scope, project_id)
          VALUES
            (${ORG}, ${USER}, ${filename}, gen_random_uuid(), ${scope === 'project' ? 'coll_listpage' : `archiv_${ORG}`},
             'completed', ${scope}, ${scope === 'project' ? projectId : null}::uuid)
        `)
      }
    })
    try {
      const level = { sort: 'name', dir: 'asc', limit: 100 } as const
      const names = (page: { rows: Array<{ filename: string }> }) => page.rows.map((row) => row.filename).sort()
      const project = async (q: string) =>
        names(await repo.listDocumentLevelPage({ kind: 'project', projectId }, ORG, { reader: REVIEWER_READER, level: { ...level, q } }))
      const office = async (q: string) =>
        names(await inTenant(() => officeShelf.listOfficeShelfDocumentLevel(ORG, { reader: REVIEWER_READER, level: { ...level, q } })))

      expect(await project('Floor Plan GF')).toEqual(['Floor_Plan_GF_Index_C.pdf'])
      expect(await project('floor-plan.gf')).toEqual(['Floor_Plan_GF_Index_C.pdf'])
      expect(await project('QA deploycheck 2285')).toEqual(['QA-deploycheck-2285.bcfzip'])
      expect(await project('Strassen plan')).toEqual(['Straßen.plan.dwg'])
      expect(await office('Protokoll Statik')).toEqual(['Protokoll-Statik.md'])
      expect(await office('uebersicht_gebaeude')).toEqual(['Übersicht Gebäude.pdf'])
      expect(await office('Übersicht-Gebäude')).toEqual(['Übersicht Gebäude.pdf'])
      expect(await project('Index C Plan')).toEqual(['Floor_Plan_GF_Index_C.pdf'])
      expect(await project('Plan or')).toEqual([])
      expect(await project('Plan G')).toEqual(['Floor_Plan_GF_Index_C.pdf'])
      expect(await project('Index P')).toEqual([])
      expect(await office('Gebäude übersicht')).toEqual(['Übersicht Gebäude.pdf'])
      expect(await project(' _-. ')).toEqual([])

      const { withNearestSpelling } = await import('./level-spelling')
      const suggested = async (q: string, shelf: DocumentShelf = { kind: 'project', projectId }) => {
        const options = { reader: REVIEWER_READER, level: { ...level, q } }
        return (await withNearestSpelling(await repo.listDocumentLevelPage(shelf, ORG, options), shelf, ORG, options)).suggestion
      }
      expect(await suggested('deploychekc')).toBe('deploycheck')
      expect(await suggested('Strasen plan')).toBe('Straßen plan')
      expect(await suggested('deploycheck')).toBeUndefined()
      expect(await suggested('Protokol')).toBeUndefined()
      expect(await suggested('Protkoll', OFFICE_SHELF)).toBe('Protokoll')
    } finally {
      await inTenant(() => db.execute(sql`DELETE FROM documents WHERE organization_id = ${ORG} AND filename IN (${sql.join(NAMES.map((name) => sql`${name}`), sql`, `)})`))
    }
  })

  describe('a folder level', () => {
    let folderId: string
    const LEVEL_ROWS: Array<{ name: string; display: string | null; size: number | null; at: string; status: string }> = [
      { name: 'b.pdf', display: 'Plan 2.pdf', size: 300, at: '2026-04-01 10:00:00.000500+00', status: 'completed' },
      { name: 'A.pdf', display: null, size: 300, at: '2026-04-01 10:00:00.000500+00', status: 'completed' },
      { name: 'a-failed.pdf', display: 'level-a.pdf', size: null, at: '2026-04-01 10:00:00.000100+00', status: 'failed' },
      { name: 'z.pdf', display: 'Aa Umbenannt.pdf', size: 10, at: '2026-03-01 09:00:00+00', status: 'pending' },
      { name: 'c.pdf', display: 'Plan 10.pdf', size: 5000, at: '2026-02-01 08:00:00.123456+00', status: 'completed' },
      { name: 'held.pdf', display: null, size: 1, at: '2026-01-15 08:00:00+00', status: 'quarantined' },
    ]
    const ORDER_BY: Record<'added' | 'edited' | 'name' | 'size', string> = {
      added: 'created_at',
      edited: `coalesce(
        (SELECT max(created_at) FROM document_versions WHERE document_id = documents.id),
        created_at)`,
      name: 'coalesce(display_name, filename) COLLATE "natural_name"',
      size: 'coalesce(file_size, -1)',
    }

    beforeAll(async () => {
      const folders = await inTenant(() =>
        db.execute<{ id: string }>(sql`
          INSERT INTO project_folders (organization_id, project_id, name, path)
          VALUES (${ORG}, ${projectId}::uuid, 'Ebene', 'Ebene')
          RETURNING id
        `),
      )
      folderId = String(Array.from(folders)[0].id)
      await inTenant(async () => {
        for (const row of LEVEL_ROWS) {
          await db.execute(sql`
            INSERT INTO documents
              (organization_id, created_by, filename, display_name, file_size, file_id, collection_name, status,
               scope, project_id, folder_id, created_at)
            VALUES
              (${ORG}, ${USER}, ${`level-${row.name}`}, ${row.display}, ${row.size}, gen_random_uuid(), 'coll_listpage',
               ${row.status}, 'project', ${projectId}::uuid, ${folderId}::uuid, ${row.at}::timestamptz)
          `)
        }
        await db.execute(sql`
          INSERT INTO documents
            (organization_id, created_by, filename, file_id, collection_name, status, scope, project_id, folder_id,
             lifecycle)
          VALUES
            (${ORG}, ${USER}, 'level-archived.pdf', gen_random_uuid(), 'coll_listpage', 'completed', 'project',
             ${projectId}::uuid, ${folderId}::uuid, 'archived')
        `)
      })
    })

    async function expectedLevel(sort: keyof typeof ORDER_BY, dir: 'asc' | 'desc'): Promise<string[]> {
      const rows = await inTenant(async () =>
        Array.from(
          await db.execute<{ id: string }>(sql`
            SELECT id FROM documents
            WHERE organization_id = ${ORG} AND scope = 'project' AND project_id = ${projectId}::uuid
              AND folder_id = ${folderId}::uuid AND lifecycle = 'active'
            ORDER BY ${sql.raw(ORDER_BY[sort])} ${sql.raw(dir.toUpperCase())}, id ASC
          `),
        ),
      )
      return rows.map((row) => String(row.id))
    }

    async function walk(
      level: Omit<import('./list-query').DocumentLevelQuery, 'cursor' | 'limit'>,
      reader: import('./document-reader').ShelfReader = REVIEWER_READER,
    ): Promise<string[]> {
      const seen: string[] = []
      let cursor: import('./list-cursor').DocumentLevelCursor | undefined
      for (let guard = 0; guard < 20; guard++) {
        const page = await repo.listDocumentLevelPage({ kind: 'project', projectId }, ORG, {
          reader,
          level: { ...level, limit: 2, cursor },
        })
        seen.push(...page.rows.map((row) => row.id))
        if (!page.nextCursor) break
        cursor = page.nextCursor
      }
      return seen
    }

    it.each([
      ['added', 'desc'],
      ['added', 'asc'],
      ['edited', 'desc'],
      ['edited', 'asc'],
      ['name', 'asc'],
      ['name', 'desc'],
      ['size', 'desc'],
      ['size', 'asc'],
    ] as const)('visits every row of the level once, in %s %s order', async (sort, dir) => {
      const seen = await walk({ folderId, sort, dir })
      expect(seen).toEqual(await expectedLevel(sort, dir))
      expect(new Set(seen).size).toBe(LEVEL_ROWS.length)
    })

    it('puts what was worked on last on top: a page by its last edit, any other file by its newest version', async () => {
      const one = async (statement: ReturnType<typeof sql>) => String(Array.from(await inTenant(() => db.execute<{ id: string }>(statement)))[0].id)
      const worked = await one(sql`
        INSERT INTO project_folders (organization_id, project_id, name, path) VALUES (${ORG}, ${projectId}::uuid, 'Zuletzt', 'Zuletzt') RETURNING id`)
      const add = (name: string, type: string, createdAt: string) =>
        one(sql`
          INSERT INTO documents (organization_id, created_by, filename, file_id, content_type, authored_by, collection_name, status, scope, project_id, folder_id, created_at)
          VALUES (${ORG}, ${USER}, ${name}, gen_random_uuid(), ${type}, 'user', 'coll_listpage', 'completed', 'project', ${projectId}::uuid, ${worked}::uuid, ${createdAt}::timestamptz)
          RETURNING id`)
      const written = (id: string, at: string) =>
        inTenant(() => db.execute(sql`INSERT INTO pages (document_id, organization_id, edited_by, edited_at) VALUES (${id}::uuid, ${ORG}, ${USER}, ${at}::timestamptz)`))
      const version = (id: string, number: number, at: string) =>
        inTenant(() =>
          db.execute(sql`
            INSERT INTO document_versions (organization_id, document_id, project_id, version_number, state, file_id, created_by, created_at)
            VALUES (${ORG}, ${id}::uuid, ${projectId}::uuid, ${number}, 'superseded', gen_random_uuid(), ${USER}, ${at}::timestamptz)`),
        )

      const oldPage = await add('Bemusterung.md', 'text/markdown', '2026-01-01 08:00:00+00')
      const revised = await add('Grundriss.pdf', 'application/pdf', '2026-01-02 08:00:00+00')
      const untouched = await add('Protokoll.pdf', 'application/pdf', '2026-05-01 08:00:00+00')
      const samePage = await add('Vergabe.md', 'text/markdown', '2026-01-03 08:00:00+00')
      await written(oldPage, '2026-06-02 08:00:00.000200+00')
      await version(oldPage, 1, '2026-06-09 08:00:00+00')
      await written(samePage, '2026-06-02 08:00:00.000100+00')
      await version(revised, 1, '2026-01-02 08:00:00+00')
      await version(revised, 2, '2026-06-01 08:00:00+00')

      const newestFirst = [oldPage, samePage, revised, untouched]
      expect(await walk({ folderId: worked, sort: 'edited', dir: 'desc' })).toEqual(newestFirst)
      expect(await walk({ folderId: worked, sort: 'edited', dir: 'asc' })).toEqual([...newestFirst].reverse())
    })

    it('keeps the level to its folder, and the root to the root', async () => {
      const inFolder = new Set(await walk({ folderId, sort: 'added', dir: 'desc' }))
      const root = await walk({ folderId: null, sort: 'added', dir: 'desc' })
      expect(root.length).toBeGreaterThan(0)
      expect(root.filter((id) => inFolder.has(id))).toEqual([])
    })

    it('reads a folder with its subfolders when asked, and leaves a same-named folder of another shelf out', async () => {
      const [child] = Array.from(
        await inTenant(() =>
          db.execute<{ id: string }>(sql`
            INSERT INTO project_folders (organization_id, project_id, parent_id, name, path)
            VALUES (${ORG}, ${projectId}::uuid, ${folderId}::uuid, 'Unter', 'Ebene/Unter')
            RETURNING id
          `),
        ),
      )
      await inTenant(() =>
        db.execute(sql`
          INSERT INTO documents
            (organization_id, created_by, filename, file_id, collection_name, status, scope, project_id, folder_id)
          VALUES
            (${ORG}, ${USER}, 'level-unter.pdf', gen_random_uuid(), 'coll_listpage', 'completed', 'project',
             ${projectId}::uuid, ${String(child.id)}::uuid)
        `),
      )
      const level = await walk({ folderId, sort: 'added', dir: 'desc' })
      const subtree = await walk({ folderId, subtree: true, sort: 'added', dir: 'desc' })
      expect(subtree).toHaveLength(level.length + 1)
      expect(subtree).toEqual(expect.arrayContaining(level))
      const named = await walk({ folderId, subtree: true, sort: 'name', dir: 'asc', q: 'unter' })
      expect(named).toHaveLength(1)
    })

    it('orders names as people read them, „Plan 2“ before „Plan 10“, across pages', async () => {
      const ids = await walk({ folderId, sort: 'name', dir: 'asc' })
      const rows = await inTenant(async () =>
        Array.from(await db.execute<{ id: string; filename: string }>(sql`SELECT id, filename FROM documents WHERE folder_id = ${folderId}::uuid`)),
      )
      const nameOf = new Map(rows.map((row) => [String(row.id), row.filename]))
      const order = ids.map((id) => nameOf.get(id))
      const plan2 = order.indexOf('level-b.pdf')
      const plan10 = order.indexOf('level-c.pdf')
      expect(plan2).toBeGreaterThanOrEqual(0)
      expect(plan10).toBeGreaterThan(plan2)
    })

    it('shows a held row to its uploader and the reviewers only', async () => {
      const everyone = await walk({ folderId, sort: 'name', dir: 'asc' })
      const uploader = await walk({ folderId, sort: 'name', dir: 'asc' }, memberReader(USER))
      const colleague = await walk({ folderId, sort: 'name', dir: 'asc' }, memberReader('user_listpage_other'))
      expect(uploader).toEqual(everyone)
      expect(colleague).toHaveLength(3)
      expect(everyone.filter((id) => colleague.includes(id))).toEqual(colleague)
    })

    it('finds a name anywhere on the shelf, case-insensitively, by the file name or the rename', async () => {
      const byFile = await walk({ sort: 'name', dir: 'asc', q: 'LEVEL-A' })
      expect(byFile).toHaveLength(2)
      const byRename = await walk({ sort: 'name', dir: 'asc', q: 'umbenannt' })
      expect(byRename).toHaveLength(1)
    })

    it('narrows to read-state families', async () => {
      expect(await walk({ folderId, sort: 'added', dir: 'desc', states: ['failed'] })).toHaveLength(1)
      expect(await walk({ folderId, sort: 'added', dir: 'desc', states: ['reading'] })).toHaveLength(1)
    })

    it('leaves the versions a list hides out of the folder count, found by id or name behind the same predicates', async () => {
      const shelf = { kind: 'project', projectId } as const
      const placed = await repo.listDocumentPlacements(shelf, ORG, ['level-A.pdf', 'level-c.pdf', 'not-here.pdf'], { reader: REVIEWER_READER })
      expect(placed.map((row) => row.filename).sort()).toEqual(['level-A.pdf', 'level-c.pdf'])
      const older = placed.filter((row) => row.filename === 'level-A.pdf').map((row) => row.id)
      const rows = await repo.summarizeShelfFolders(shelf, ORG, { reader: REVIEWER_READER }, older)
      expect(rows.find((row) => row.folderId === folderId)).toMatchObject({ total: 5, readable: 2 })
      expect(await repo.listDocumentPlacements(shelf, 'org_elsewhere', older, { reader: REVIEWER_READER })).toEqual([])
      expect(await repo.listShelfCollections(shelf, ORG, { reader: REVIEWER_READER })).toContain('coll_listpage')
    })

    it('counts the level in the shelf summary by family, archived and held rows as the listing has them', async () => {
      const rows = await repo.summarizeShelfFolders({ kind: 'project', projectId }, ORG, { reader: REVIEWER_READER })
      expect(rows.find((row) => row.folderId === folderId)).toMatchObject({
        total: 6,
        readable: 3,
        reading: 1,
        failed: 1,
        held: 1,
        unindexed: 0,
        latest: '2026-04-01T10:00:00.000Z',
      })
      const colleague = await repo.summarizeShelfFolders({ kind: 'project', projectId }, ORG, {
        reader: memberReader('user_listpage_other'),
      })
      expect(colleague.find((row) => row.folderId === folderId)).toMatchObject({
        total: 3,
        readable: 3,
        reading: 0,
        failed: 0,
        held: 0,
      })
    })
  })
})
