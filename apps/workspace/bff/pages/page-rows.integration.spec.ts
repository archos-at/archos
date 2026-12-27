/**
 * @vitest-environment node
 */
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { isPage } from './page-document'

const url = process.env.TEST_DATABASE_URL
const ORG = `org_page_rows_${Date.now()}`
const USER = 'user_page_rows'

const TYPES = [null, '', 'text/markdown', 'Text/Markdown; charset=utf-8', 'text/x-markdown', 'application/octet-stream', 'text/plain', 'application/pdf']
const NAMES = ['Notiz.md', 'Notiz.MARKDOWN', 'Notiz.pdf', 'md']
const AUTHORS = ['user', 'agent'] as const
const PROVENANCE = { user: { producer: null, ref: null, kind: null }, agent: { producer: 'chat', ref: 'conv-1', kind: 'conversation' } } as const

const CASES = TYPES.flatMap((contentType, _index, types) => NAMES.flatMap((filename) => AUTHORS.map((authoredBy, author) => ({ contentType, filename: `${types.indexOf(contentType)}-${author}-${filename}`, authoredBy, scope: 'office_shelf' as const }))))

describe.skipIf(!url)('which rows are pages, asked in the query and of a loaded document', () => {
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let inTenant: <T>(run: () => Promise<T>) => Promise<T>

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    const { withTenant } = await import('@/lib/db/tenant-context')
    db = (await import('@/lib/db')).getDb()
    inTenant = (run) => withTenant({ organizationId: ORG, userId: USER }, run)
  })

  afterAll(async () => {
    if (!db) return
    const { withPlatformAccess } = await import('@/lib/db/tenant-context')
    await withPlatformAccess('test teardown', () => db.execute(sql`DELETE FROM documents WHERE organization_id = ${ORG}`))
    await (await import('@/lib/db')).closeDb()
  })

  it('are the same', async () => {
    const { documents } = await import('@/lib/db/schema/documents')
    const { isPageRow } = await import('./page-rows')
    const rows = await inTenant(async () => {
      for (const { contentType, filename, authoredBy, scope } of CASES) {
        const { producer, ref, kind } = PROVENANCE[authoredBy]
        await db.execute(sql`
          INSERT INTO documents (organization_id, created_by, filename, file_id, content_type, authored_by, authored_by_producer, authored_by_ref, authored_by_ref_kind, collection_name, status, scope)
          VALUES (${ORG}, ${USER}, ${filename}, gen_random_uuid(), ${contentType}, ${authoredBy}, ${producer}, ${ref}, ${kind}, 'coll_page_rows', 'completed', ${scope})`)
      }
      return db
        .select({ contentType: documents.contentType, filename: documents.filename, authoredBy: documents.authoredBy, scope: documents.scope, page: isPageRow().mapWith(Boolean) })
        .from(documents)
        .where(sql`${documents.organizationId} = ${ORG}`)
    })
    expect(rows).toHaveLength(CASES.length)
    expect(rows.filter(({ page }) => page).length).toBeGreaterThan(0)
    expect(rows.filter((row) => row.page !== isPage(row as never))).toEqual([])
  })
})
