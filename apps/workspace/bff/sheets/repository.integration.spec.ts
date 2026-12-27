/**
 * @vitest-environment node
 *
 * The page map (migration 0288) against a REAL Postgres through the restricted
 * runtime role:
 *
 *   bash scripts/rls-test-db.sh --only bff/sheets/repository.integration.spec.ts
 *
 * What it proves, each a claim about SQL a mocked handle cannot disagree with:
 *   - a reading replaces a document's rows, and an empty one clears them;
 *   - another organization reads none of them and cannot plant one;
 *   - a reader who may not see the document (somebody else's held upload)
 *     reads none of its pages, and a hidden folder hides them too;
 *   - the drawing number filter matches however the number is spelled;
 *   - the CHECKs refuse a view on a page that is no drawing and a title block
 *     off the page.
 *
 * `task db:test:rls` (scripts/rls-test-db.sh) runs it with the other suites.
 */

import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { MappedPage } from './sheet-wire'


const url = process.env.TEST_DATABASE_URL
const STAMP = Date.now()
const ORG = `org_sheets_${STAMP}`
const OTHER_ORG = `${ORG}_other`
const USER = `user_sheets_${STAMP}`
const UPLOADER = `${USER}_uploader`

describe('the sheet index suite is not silently skipped in CI', () => {
  it('has a database to run against', () => {
    if (!process.env.RLS_SUITE_REQUIRED) return
    expect(url, 'TEST_DATABASE_URL is unset while RLS_SUITE_REQUIRED is set').toBeTruthy()
  })
})

const page = (number: number, overrides: Partial<MappedPage> = {}): MappedPage => ({
  page: number,
  kind: 'drawing',
  view: 'floor_plan',
  storey: 'ground',
  titleBlock: { x: 0.74, y: 0.73, w: 0.25, h: 0.24 },
  drawingNumber: 'EP-03',
  revisionIndex: 'B',
  scale: '1:100',
  sources: { kind: { source: 'decision', p: 0.97 }, drawingNumber: { source: 'title_block_text' } },
  ...overrides,
})

describe.skipIf(!url)('the page map against live Postgres', () => {
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let withPlatformAccess: typeof import('@/lib/db/tenant-context').withPlatformAccess
  let repo: typeof import('./repository')
  let readers: typeof import('@/lib/documents/visibility')
  const ids = { project: '', older: '', newer: '', held: '', folder: '', hidden: '' }
  const collection = `proj_sheets_${STAMP}`

  const inOrg = <T>(organizationId: string, run: () => PromiseLike<T>) =>
    withTenant({ organizationId, userId: USER }, run)
  const first = (rows: Iterable<{ id: unknown }>) => String(Array.from(rows)[0]?.id)

  async function document(filename: string, options: { held?: boolean; folder?: string } = {}): Promise<string> {
    return first(
      await inOrg(ORG, () =>
        db.execute<{ id: string }>(sql`
          insert into documents (organization_id, project_id, scope, filename, file_id, collection_name, created_by,
                                 status, screening_outcome, folder_id)
          values (${ORG}, ${ids.project}::uuid, 'project', ${filename}, gen_random_uuid(), ${collection},
                  ${options.held ? UPLOADER : USER}, ${options.held ? 'quarantined' : 'completed'},
                  ${options.held ? 'quarantined' : 'clean'}, ${options.folder ?? null}::uuid) returning id`)
      )
    )
  }

  const list = (
    filter: Partial<import('./repository').SheetFilter> = {},
    reader: import('@/lib/documents/visibility').DocumentReader = readers.memberReader(USER)
  ) =>
    inOrg(ORG, () =>
      repo.listProjectSheets({ organizationId: ORG, projectId: ids.project, hiddenFolderIds: [], limit: 100, ...filter }, reader)
    )

  async function refusal(run: () => PromiseLike<unknown>): Promise<string> {
    try {
      await run()
    } catch (error) {
      const said: string[] = []
      for (let current: unknown = error; current instanceof Error; current = current.cause) {
        const name = (current as { constraint_name?: unknown }).constraint_name
        if (typeof name === 'string') return name
        said.push(current.message)
      }
      return said.join(' <- ')
    }
    return 'accepted'
  }

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    const context = await import('@/lib/db/tenant-context')
    withTenant = context.withTenant
    withPlatformAccess = context.withPlatformAccess
    db = (await import('@/lib/db')).getDb()
    repo = await import('./repository')
    readers = await import('@/lib/documents/visibility')
    ids.project = first(
      await inOrg(ORG, () =>
        db.execute<{ id: string }>(sql`
          insert into projects (organization_id, name, created_by, collection_name)
          values (${ORG}, 'Wohnbau', ${USER}, ${collection}) returning id`)
      )
    )
    ids.hidden = first(
      await inOrg(ORG, () =>
        db.execute<{ id: string }>(sql`
          insert into project_folders (organization_id, project_id, name, path)
          values (${ORG}, ${ids.project}::uuid, 'Vertraulich', 'Vertraulich') returning id`)
      )
    )
    ids.older = await document('Planung_alt.pdf')
    ids.newer = await document('scan_0314.pdf')
    ids.held = await document('held.pdf', { held: true })
    ids.folder = await document('hidden.pdf', { folder: ids.hidden })
  })

  afterAll(async () => {
    if (!db) return
    await withPlatformAccess('test teardown', async () => {
      for (const organizationId of [ORG, OTHER_ORG]) {
        await db.execute(sql`delete from projects where organization_id = ${organizationId}`)
      }
    })
    const { closeDb } = await import('@/lib/db')
    await closeDb()
  })

  it('finds a project document of its collection for the writer, and nothing in another collection', async () => {
    expect(await inOrg(ORG, () => repo.findMappableDocument(ORG, ids.older, collection))).toBe(true)
    expect(await inOrg(ORG, () => repo.findMappableDocument(ORG, ids.older, 'proj_other'))).toBe(false)
    expect(await inOrg(OTHER_ORG, () => repo.findMappableDocument(OTHER_ORG, ids.older, collection))).toBe(false)
  })

  it('replaces a reading and an empty reading clears it', async () => {
    await inOrg(ORG, () => repo.replacePageMap(ORG, ids.older, 'jev', [page(1), page(2, { kind: 'text', view: null })]))
    await inOrg(ORG, () => repo.replacePageMap(ORG, ids.older, 'jev', [page(1)]))
    expect((await list()).filter((row) => row.documentId === ids.older).map((row) => row.page)).toEqual([1])

    await inOrg(ORG, () => repo.replacePageMap(ORG, ids.older, '', []))
    expect((await list()).filter((row) => row.documentId === ids.older)).toEqual([])
  })

  it('lists the sheets a member may see, by drawing number however spelled, and hides held and hidden pages', async () => {
    await inOrg(ORG, () => repo.replacePageMap(ORG, ids.older, 'jev', [page(1)]))
    await inOrg(ORG, () => repo.replacePageMap(ORG, ids.newer, 'jev', [page(1, { drawingNumber: 'EP 03', revisionIndex: 'C' })]))
    await inOrg(ORG, () => repo.replacePageMap(ORG, ids.held, 'jev', [page(1)]))
    await inOrg(ORG, () => repo.replacePageMap(ORG, ids.folder, 'jev', [page(1)]))

    const seen = await list({ drawingKey: 'ep03', hiddenFolderIds: [ids.hidden] })
    expect(seen.map((row) => row.documentName).sort()).toEqual(['Planung_alt.pdf', 'scan_0314.pdf'])
    expect(seen[0]).toMatchObject({ titleBlock: { x: 0.74, y: 0.73, w: 0.25, h: 0.24 }, scale: '1:100' })

    const uploader = await list({ drawingKey: 'ep03' }, readers.memberReader(UPLOADER))
    expect(uploader.map((row) => row.documentName)).toContain('held.pdf')
    expect(await list({ kind: 'photo' })).toEqual([])
  })

  it('finds a drawing number written with a capital umlaut', async () => {
    await inOrg(ORG, () => repo.replacePageMap(ORG, ids.older, 'jev', [page(1, { drawingNumber: 'TÜ-03' })]))
    expect((await list({ drawingKey: 'tü03' })).map((row) => row.documentName)).toEqual(['Planung_alt.pdf'])
  })

  it('reads the pages of named documents, with their scale, and nothing of a held one for a screened read', async () => {
    await inOrg(ORG, () =>
      repo.replacePageMap(ORG, ids.older, 'jev', [page(1), page(2, { kind: 'text', view: null, scale: null })])
    )
    await inOrg(ORG, () => repo.replacePageMap(ORG, ids.held, 'jev', [page(1)]))

    const pages = await inOrg(ORG, () => repo.listDocumentSheets(ORG, [ids.older, ids.held], readers.SCREENED_ONLY))
    expect(pages).toEqual([
      { documentId: ids.older, page: 1, kind: 'drawing', drawingNumber: 'EP-03', revisionIndex: 'B', scale: '1:100' },
      { documentId: ids.older, page: 2, kind: 'text', drawingNumber: 'EP-03', revisionIndex: 'B', scale: null },
    ])
    expect(await inOrg(OTHER_ORG, () => repo.listDocumentSheets(OTHER_ORG, [ids.older], readers.SCREENED_ONLY))).toEqual([])
  })

  it('keeps another organization out on both sides', async () => {
    await inOrg(ORG, () => repo.replacePageMap(ORG, ids.older, 'jev', [page(1)]))
    const foreign = await inOrg(OTHER_ORG, () =>
      repo.listProjectSheets(
        { organizationId: OTHER_ORG, projectId: ids.project, hiddenFolderIds: [], limit: 100 },
        readers.memberReader(USER)
      )
    )
    expect(foreign).toEqual([])
    expect(await refusal(() => inOrg(OTHER_ORG, () => repo.replacePageMap(OTHER_ORG, ids.older, 'jev', [page(5)])))).not.toBe(
      'accepted'
    )
  })

  it('refuses a view on a page that is no drawing and a title block off the page', async () => {
    const raw = (values: { kind: string; view: string | null; x: number; w: number }) =>
      inOrg(ORG, () =>
        db.execute(sql`
          insert into document_page_map (organization_id, document_id, page, kind, view, title_block_x, title_block_y,
                                         title_block_w, title_block_h, model)
          values (${ORG}, ${ids.newer}::uuid, 99, ${values.kind}, ${values.view}, ${values.x}, 0.5, ${values.w}, 0.2, 'jev')`)
      )
    expect(await refusal(() => raw({ kind: 'text', view: 'section', x: 0.1, w: 0.2 }))).toBe(
      'document_page_map_view_on_a_drawing'
    )
    expect(await refusal(() => raw({ kind: 'drawing', view: null, x: 0.9, w: 0.2 }))).toBe(
      'document_page_map_title_block_on_page'
    )
  })

  it('stores a storey only as a language-neutral code (migration 0290)', async () => {
    const storey = (value: string) =>
      inOrg(ORG, () =>
        db.execute(sql`
          insert into document_page_map (organization_id, document_id, page, kind, view, storey, model)
          values (${ORG}, ${ids.newer}::uuid, 98, 'drawing', 'floor_plan', ${value}, 'jev')
          on conflict (document_id, page) do update set storey = excluded.storey`)
      )
    expect(await refusal(() => storey('upper_12'))).toBe('accepted')
    expect(await refusal(() => storey('EG'))).toBe('document_page_map_storey_known')
    expect(await refusal(() => storey('1. OG'))).toBe('document_page_map_storey_known')
  })
})
