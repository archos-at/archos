/**
 * @vitest-environment node
 */

import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const url = process.env.TEST_DATABASE_URL
const STAMP = Date.now()
const ORG = `org_drawings_${STAMP}`
const OTHER_ORG = `${ORG}_other`
const USER = `user_drawings_${STAMP}`
const COLLEAGUE = `${USER}_colleague`

describe('the plan drawings suite is not silently skipped in CI', () => {
  it('has a database to run against', () => {
    if (!process.env.RLS_SUITE_REQUIRED) return
    expect(url, 'TEST_DATABASE_URL is unset while RLS_SUITE_REQUIRED is set').toBeTruthy()
  })
})

describe.skipIf(!url)('plan drawings against live Postgres', () => {
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let withPlatformAccess: typeof import('@/lib/db/tenant-context').withPlatformAccess
  let repo: typeof import('./repository')
  let readers: typeof import('@/lib/documents/visibility')
  const ids = { project: '', document: '', version: '', older: '' }

  const inOrg = <T>(organizationId: string, run: () => PromiseLike<T>) => withTenant({ organizationId, userId: USER }, run)
  const first = (rows: Iterable<{ id: unknown }>) => String(Array.from(rows)[0]?.id)
  const on = (versionId: string, organizationId = ORG) => ({ organizationId, documentId: ids.document, versionId })
  const hand = (id: string) => [{ id, type: 'freedraw', x: 1, y: 1 }]
  const save = (userId: string, elements: { id: string; type: string }[], replaces: { id: string; revision: number }[] = [], page = 1) =>
    repo.replaceOwnDrawings(on(ids.version), { page, userId, elements, replaces })
  const list = (versionId: string, organizationId = ORG) =>
    repo.listDrawings(on(versionId, organizationId), readers.memberReader(USER), { limit: 50, offset: 0 })

  async function version(state: 'published' | 'superseded', number: number): Promise<string> {
    return first(
      await inOrg(ORG, () =>
        db.execute<{ id: string }>(sql`
          insert into document_versions (organization_id, document_id, project_id, version_number, state, file_id,
                                         content_hash, created_by, approved_by, approved_at)
          values (${ORG}, ${ids.document}::uuid, ${ids.project}::uuid, ${number}, ${state},
                  gen_random_uuid(), ${`sha256:${STAMP}${number}`}, ${USER}, ${USER}, now())
          returning id`)
      )
    )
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
          values (${ORG}, 'Schule', ${USER}, ${`proj_drawings_${STAMP}`}) returning id`)
      )
    )
    ids.document = first(
      await inOrg(ORG, () =>
        db.execute<{ id: string }>(sql`
          insert into documents (organization_id, project_id, scope, filename, file_id, collection_name, created_by, status, screening_outcome)
          values (${ORG}, ${ids.project}::uuid, 'project', 'EG_Grundriss.pdf', gen_random_uuid(), ${`proj_drawings_${STAMP}`}, ${USER}, 'completed', 'clean')
          returning id`)
      )
    )
    ids.older = await version('superseded', 1)
    ids.version = await version('published', 2)
  })

  afterAll(async () => {
    if (!db) return
    await withPlatformAccess('test teardown', () => db.execute(sql`delete from projects where organization_id = ${ORG}`))
    const { closeDb } = await import('@/lib/db')
    await closeDb()
  })

  it('keeps one scene per person and page, and refuses one over a drawing that changed', async () => {
    const mine = await save(USER, hand('a'))
    if (!mine || mine === 'conflict') throw new Error('not saved')
    expect(await save(USER, hand('b'))).toBe('conflict')
    expect(await save(USER, hand('b'), [{ id: mine.id, revision: 1 }])).toMatchObject({ id: mine.id, revision: 2 })
    expect(await save(USER, hand('c'), [{ id: mine.id, revision: 1 }])).toBe('conflict')
    expect(await save(COLLEAGUE, hand('d'))).toMatchObject({ revision: 1 })
    expect((await list(ids.version)).map((row) => row.createdBy)).toEqual([USER, COLLEAGUE])
  })

  it('takes one of two scenes saved at the same moment', async () => {
    const saved = await Promise.all([save(USER, hand('x'), [], 2), save(USER, hand('y'), [], 2)])
    expect(saved.filter((one) => one === 'conflict')).toHaveLength(1)
  })

  it('removes the drawing with an empty scene', async () => {
    const mine = await save(USER, hand('a'), [], 3)
    if (!mine || mine === 'conflict') throw new Error('not saved')
    expect(await save(USER, [], [{ id: mine.id, revision: 1 }], 3)).toBeNull()
    expect((await list(ids.version)).filter((row) => row.page === 3)).toEqual([])
  })

  it('copies an older version’s drawings once, and names both versions', async () => {
    await repo.insertDrawing({ ...on(ids.older), page: 1, form: 'skeleton', elements: [{ type: 'rectangle' }], authorKind: 'agent', createdBy: USER })
    const author = { authorKind: 'person' as const, createdBy: USER }
    expect(await repo.copyDrawings(on(ids.older), on(ids.version), author)).toBe(1)
    expect(await repo.copyDrawings(on(ids.older), on(ids.version), author)).toBe(0)
    const versions = await repo.versionsWithDrawings(ORG, [ids.document], readers.memberReader(USER))
    expect(versions.map(({ versionId, byAgent }) => [versionId, byAgent])).toEqual([
      [ids.version, false],
      [ids.older, true],
    ])
  })

  it('shows nothing to another organization', async () => {
    expect(await list(ids.version, OTHER_ORG)).toEqual([])
    const [row] = await list(ids.version)
    expect(await repo.findDrawing(OTHER_ORG, ids.document, row.id)).toBeNull()
    const seen = await inOrg(OTHER_ORG, () => db.execute(sql`select id from plan_drawings where document_id = ${ids.document}`))
    expect(Array.from(seen)).toEqual([])
  })
})
