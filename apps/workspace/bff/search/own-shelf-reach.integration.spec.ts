/**
 * @vitest-environment node
 */
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { SearchScope } from './search-wire'

const url = process.env.TEST_DATABASE_URL
const STAMP = `${Date.now()}_${process.pid}`
const ORG = `org_own_reach_${STAMP}`
const OTHER_ORG = `org_own_reach_b_${STAMP}`
const ME = `user_me_${STAMP}`
const COLLEAGUE = `user_colleague_${STAMP}`

const sessionOf = (userId: string): AuthorizedSession =>
  ({ userId, organizationId: ORG, organizationMembershipId: `om_${userId}`, email: `${userId}@example.test`, role: 'member', roles: ['member'], permissions: [] }) as unknown as AuthorizedSession

describe.skipIf(!url)('a search of the office together with one’s own shelf, against Postgres', () => {
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let context: typeof import('@/lib/db/tenant-context')
  let reaches: typeof import('./reach')
  let repo: typeof import('./document-repository')

  const as = <T>(organizationId: string, userId: string, run: () => PromiseLike<T>): Promise<T> => context.withTenant({ organizationId, userId }, run)

  async function insertPage(filename: string, at: { org?: string; owner?: string; folderId?: string } = {}): Promise<void> {
    const { org = ORG, owner, folderId = null } = at
    await as(org, owner ?? ME, () =>
      db.execute(sql`
        INSERT INTO documents (organization_id, scope, owner_user_id, created_by, filename, file_id, collection_name, status, folder_id)
        VALUES (${org}, ${owner ? 'personal' : 'office_shelf'}, ${owner ?? null}, ${owner ?? ME}, ${filename}, gen_random_uuid(), ${`shelf_${STAMP}`}, 'completed', ${folderId}::uuid)`)
    )
  }

  async function found(userId: string, scope: SearchScope): Promise<string[]> {
    const { rows } = await as(ORG, userId, async () => {
      const reach = await reaches.reachFor(sessionOf(userId), scope)
      const query = { filters: {}, text: { text: 'Bauherr', contentKeys: [] }, citedBy: null, citing: null }
      return repo.searchDocumentPage(reach, query, { sort: 'relevance', dir: 'desc', limit: 20, offset: 0 })
    })
    return rows.map(({ filename }) => filename).sort()
  }

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    context = await import('@/lib/db/tenant-context')
    db = (await import('@/lib/db')).getDb()
    reaches = await import('./reach')
    repo = await import('./document-repository')
    const [binned] = [
      ...(await as(ORG, ME, () =>
        db.execute<{ id: string }>(sql`
          INSERT INTO project_folders (organization_id, scope, owner_user_id, name, path) VALUES (${ORG}, 'personal', ${ME}, 'Alt', 'Alt') RETURNING id`)
      )),
    ]
    await insertPage('Bauherr Büro.md')
    await insertPage('Bauherr meins.md', { owner: ME })
    await insertPage('Bauherr gelöscht.md', { owner: ME, folderId: binned.id })
    await insertPage('Bauherr der Kollegin.md', { owner: COLLEAGUE })
    await insertPage('Bauherr anderswo.md', { org: OTHER_ORG, owner: ME })
    await as(ORG, ME, () => db.execute(sql`UPDATE project_folders SET deleted_at = now(), bin_root_id = id WHERE id = ${binned.id}::uuid`))
  })

  afterAll(async () => {
    if (!db) return
    await context.withPlatformAccess('test: clean up the own shelf search', async () => {
      await db.execute(sql`DELETE FROM documents WHERE organization_id IN (${ORG}, ${OTHER_ORG})`)
      await db.execute(sql`DELETE FROM project_folders WHERE organization_id = ${ORG}`)
    })
    await (await import('@/lib/db')).closeDb()
  })

  it('finds what lies on one’s own shelf beside the office’s, without what was deleted, a colleague’s or another office’s', async () => {
    expect(await found(ME, { kind: 'office', withOwn: true })).toEqual(['Bauherr Büro.md', 'Bauherr meins.md'])
    expect(await found(COLLEAGUE, { kind: 'office', withOwn: true })).toEqual(['Bauherr Büro.md', 'Bauherr der Kollegin.md'])
  })

  it('leaves the own shelf out unless it is asked for', async () => {
    expect(await found(ME, { kind: 'office' })).toEqual(['Bauherr Büro.md'])
    expect(await found(ME, { kind: 'personal' })).toEqual(['Bauherr meins.md'])
  })
})
