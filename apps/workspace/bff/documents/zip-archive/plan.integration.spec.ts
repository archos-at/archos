/** @vitest-environment node */
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'

const url = process.env.TEST_DATABASE_URL
const ORG = `org_zip_${Date.now()}`
const USER = 'user_zip'
const session = { userId: USER, email: 'zip@example.test', organizationId: ORG, permissions: [], role: 'member' } as unknown as AuthorizedSession

describe.skipIf(!url)('what a ZIP of the shelf holds, against Postgres', () => {
  const ids: string[] = []
  let planZip: typeof import('./plan').planZip

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    const { withTenant } = await import('@/lib/db/tenant-context')
    const { getDb } = await import('@/lib/db')
    planZip = (await import('./plan')).planZip
    const add = async (filename: string, contentType: string, authoredBy: 'user' | 'agent'): Promise<void> => {
      const agentsOwn = (value: string): string | null => (authoredBy === 'agent' ? value : null)
      const rows = await withTenant({ organizationId: ORG, userId: USER }, () =>
        getDb().execute<{ id: string }>(sql`
          INSERT INTO documents (organization_id, created_by, filename, file_id, collection_name, status, scope, content_type, authored_by, authored_by_producer, authored_by_ref, authored_by_ref_kind)
          VALUES (${ORG}, ${USER}, ${filename}, gen_random_uuid(), ${`archiv_${ORG}`}, 'completed', 'office_shelf', ${contentType}, ${authoredBy}, ${agentsOwn('report')}, ${agentsOwn('conv-1')}, ${agentsOwn('conversation')})
          RETURNING id
        `),
      )
      ids.push(String(Array.from(rows)[0].id))
    }
    await add('Bemusterung.md', 'text/markdown', 'user')
    await add('Auswertung.md', 'text/markdown', 'agent')
    await add('Grundriss.pdf', 'application/pdf', 'user')
  })
  afterAll(() => vi.unstubAllEnvs())

  it('tells a page the office writes in from a file, and calls only the page a PDF', async () => {
    const plan = await planZip(session, { scope: 'office_shelf', documentIds: ids, name: 'Auswahl' })
    expect(plan.entries.map(({ path, isPage }) => [path, isPage])).toEqual([
      ['Bemusterung.pdf', true],
      ['Auswertung.md', false],
      ['Grundriss.pdf', false],
    ])
  })
})
