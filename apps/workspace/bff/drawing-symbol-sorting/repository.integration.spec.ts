/**
 * @vitest-environment node
 *
 * Drawing symbol sorting (migration 0296) against a REAL Postgres through the
 * restricted runtime role:
 *
 *   TEST_DATABASE_URL=postgres://app_rw@host:port/app \
 *     npx vitest run bff/drawing-symbol-sorting/repository.integration.spec.ts
 *
 * What it proves, each a claim about SQL a mocked handle cannot disagree with:
 *   - a sorting reads back as written: kinds and groups in their order, each
 *     group's shares by kind name;
 *   - writing the page again replaces all of it, shares included, and leaves
 *     another page and another version alone;
 *   - a version of another document is no sortable version, and the FK
 *     refuses a row that pairs them;
 *   - another organization reads none of it, and a reader who may not see the
 *     document (a held upload of somebody else) neither finds the version nor
 *     reads the sorting;
 *   - the CHECKs and indexes refuse a role, a share and a case-folded name
 *     twice.
 *
 * `task db:test:rls` (scripts/rls-test-db.sh) runs it with the other suites.
 */

import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

const url = process.env.TEST_DATABASE_URL
const STAMP = Date.now()
const ORG = `org_symbols_${STAMP}`
const OTHER_ORG = `${ORG}_other`
const USER = `user_symbols_${STAMP}`
const UPLOADER = `${USER}_uploader`

describe('the drawing symbol sorting suite is not silently skipped in CI', () => {
  it('has a database to run against', () => {
    if (!process.env.RLS_SUITE_REQUIRED) return
    expect(url, 'TEST_DATABASE_URL is unset while RLS_SUITE_REQUIRED is set').toBeTruthy()
  })
})

describe.skipIf(!url)('drawing symbol sorting against live Postgres', () => {
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let withPlatformAccess: typeof import('@/lib/db/tenant-context').withPlatformAccess
  let repo: typeof import('./repository')
  let readers: typeof import('@/lib/documents/visibility')
  const ids = { project: '', document: '', other: '', held: '', v1: '', v2: '', otherVersion: '', heldVersion: '' }

  const inOrg = <T>(organizationId: string, run: () => PromiseLike<T>) => withTenant({ organizationId, userId: USER }, run)
  const first = (rows: Iterable<{ id: unknown }>) => String(Array.from(rows)[0]?.id)

  async function project(organizationId: string, name: string): Promise<string> {
    return first(
      await inOrg(organizationId, () =>
        db.execute<{ id: string }>(sql`
          insert into projects (organization_id, name, created_by, collection_name)
          values (${organizationId}, ${name}, ${USER}, ${`proj_sym_${name}_${STAMP}`}) returning id`)
      )
    )
  }

  async function document(filename: string, held = false): Promise<string> {
    return first(
      await inOrg(ORG, () =>
        db.execute<{ id: string }>(sql`
          insert into documents (organization_id, project_id, scope, filename, storage_key, collection_name, created_by,
                                 status, screening_outcome)
          values (${ORG}, ${ids.project}::uuid, 'project', ${filename}, ${`k/${STAMP}/${filename}`},
                  ${`proj_sym_${ids.project}`}, ${held ? UPLOADER : USER}, ${held ? 'quarantined' : 'completed'},
                  ${held ? 'quarantined' : 'clean'}) returning id`)
      )
    )
  }

  async function version(documentId: string, number: number, state: 'published' | 'superseded'): Promise<string> {
    return first(
      await inOrg(ORG, () =>
        db.execute<{ id: string }>(sql`
          insert into document_versions (organization_id, document_id, project_id, version_number, state, storage_key,
                                         content_hash, created_by, approved_by, approved_at)
          values (${ORG}, ${documentId}::uuid, ${ids.project}::uuid, ${number}, ${state},
                  ${`k/${STAMP}/${documentId}/v${number}`}, ${`sha256:${STAMP}${documentId}${number}`}, ${USER}, ${USER}, now())
          returning id`)
      )
    )
  }

  const SORTING: import('./wire').SymbolSorting = {
    kinds: [
      { name: 'Steckdose', looks: 'a circle with two lines', role: 'counted' },
      { name: 'Schnittlinie', looks: 'a dashed line', role: 'mark' },
      { name: 'Lampe', looks: '', role: 'asked' },
    ],
    groups: [
      { fingerprint: 'fp-b', nothing: 0.6, shares: { Schnittlinie: 0.3, Steckdose: 0.1 } },
      { fingerprint: 'fp-a', nothing: 0.05, shares: { Steckdose: 0.95 } },
      { fingerprint: 'fp-c', nothing: 1, shares: {} },
    ],
  }

  const page = (extra: Partial<import('./repository').SortedPage> = {}) => ({
    organizationId: ORG,
    documentId: ids.document,
    versionId: ids.v2,
    page: 1,
    ...extra,
  })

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
    ids.project = await project(ORG, 'Wohnbau')
    await project(OTHER_ORG, 'Fremd')
    ids.document = await document('E_Grundriss.pdf')
    ids.other = await document('E_Schnitt.pdf')
    ids.held = await document('Held_Grundriss.pdf', true)
    ids.v1 = await version(ids.document, 1, 'superseded')
    ids.v2 = await version(ids.document, 2, 'published')
    ids.otherVersion = await version(ids.other, 1, 'published')
    ids.heldVersion = await version(ids.held, 1, 'published')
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

  it('reads nothing where nothing is stored', async () => {
    expect(await repo.readSymbolSorting(page({ page: 7 }), readers.memberReader(USER))).toBeNull()
  })

  it('reads a sorting back as written: kinds and groups in order, shares by kind name in kind order', async () => {
    await repo.replaceSymbolSorting(page(), SORTING)
    const read = await repo.readSymbolSorting(page(), readers.memberReader(USER))
    expect(read).toEqual(SORTING)
    expect(Object.keys(read!.groups[0].shares)).toEqual(['Steckdose', 'Schnittlinie'])
  })

  it('replaces the whole page in one write, and leaves another page and another version alone', async () => {
    await repo.replaceSymbolSorting(page({ page: 2 }), SORTING)
    await repo.replaceSymbolSorting(page({ versionId: ids.v1 }), SORTING)
    const again: import('./wire').SymbolSorting = {
      kinds: [{ name: 'STECKDOSE', looks: 'now upper case', role: 'counted' }],
      groups: [{ fingerprint: 'fp-a', nothing: 0.2, shares: { STECKDOSE: 0.8 } }],
    }
    await repo.replaceSymbolSorting(page(), again)
    expect(await repo.readSymbolSorting(page(), readers.memberReader(USER))).toEqual(again)
    expect(await repo.readSymbolSorting(page({ page: 2 }), readers.memberReader(USER))).toEqual(SORTING)
    expect(await repo.readSymbolSorting(page({ versionId: ids.v1 }), readers.memberReader(USER))).toEqual(SORTING)
    const shares = await inOrg(ORG, () =>
      db.execute<{ n: number }>(sql`
        select count(*)::int as n from drawing_symbol_group_kinds gk
        join drawing_symbol_groups g on g.id = gk.group_id
        where g.version_id = ${ids.v2}::uuid and g.page = 1`)
    )
    expect(Array.from(shares)[0]?.n).toBe(1)
  })

  it('writes an empty sorting as nothing stored', async () => {
    await repo.replaceSymbolSorting(page({ page: 3 }), SORTING)
    await repo.replaceSymbolSorting(page({ page: 3 }), { kinds: [], groups: [] })
    expect(await repo.readSymbolSorting(page({ page: 3 }), readers.memberReader(USER))).toBeNull()
  })

  it('finds a version only of its own document, and the FK refuses a row that pairs them otherwise', async () => {
    expect(await repo.findSortableVersion(ORG, ids.document, ids.v2, readers.memberReader(USER))).toEqual({
      collectionName: `proj_sym_${ids.project}`,
    })
    expect(await repo.findSortableVersion(ORG, ids.document, ids.otherVersion, readers.memberReader(USER))).toBeNull()
    expect(
      await refusal(() => repo.replaceSymbolSorting(page({ versionId: ids.otherVersion }), SORTING))
    ).toBe('drawing_symbol_kinds_version_fk')
  })

  it('hides a held upload of somebody else from the asker, and shows it to its uploader and an internal read', async () => {
    const held = page({ documentId: ids.held, versionId: ids.heldVersion })
    await repo.replaceSymbolSorting(held, SORTING)
    expect(await repo.findSortableVersion(ORG, ids.held, ids.heldVersion, readers.memberReader(USER))).toBeNull()
    expect(await repo.readSymbolSorting(held, readers.memberReader(USER))).toBeNull()
    expect(await repo.readSymbolSorting(held, readers.memberReader(UPLOADER))).toEqual(SORTING)
    expect(await repo.readSymbolSorting(held, readers.internalRead('reloaded'))).toEqual(SORTING)
  })

  it('reads nothing of it from another organization, and plants nothing there', async () => {
    expect(await repo.readSymbolSorting(page({ organizationId: OTHER_ORG }), readers.internalRead('reloaded'))).toBeNull()
    expect(await repo.findSortableVersion(OTHER_ORG, ids.document, ids.v2, readers.internalRead('reloaded'))).toBeNull()
    const planted = await refusal(() =>
      inOrg(OTHER_ORG, () =>
        db.execute(sql`
          insert into drawing_symbol_kinds (organization_id, document_id, version_id, page, position, name, looks, role)
          values (${ORG}, ${ids.document}::uuid, ${ids.v2}::uuid, 9, 0, 'Fremd', '', 'counted')`)
      )
    )
    expect(planted).not.toBe('accepted')
  })

  it('pins every row to its organization: another tenant can point at neither our document nor our sorting', async () => {
    await repo.replaceSymbolSorting(page({ page: 7 }), SORTING)
    const ours = await withPlatformAccess('test: read our ids', () =>
      db.execute<{ group_id: string; kind_id: string }>(sql`
        select g.id as group_id, k.id as kind_id from drawing_symbol_groups g, drawing_symbol_kinds k
        where g.organization_id = ${ORG} and k.organization_id = ${ORG} and g.page = 7 and k.page = 7
          and g.fingerprint = 'fp-c' limit 1`)
    )
    const [{ group_id: groupId, kind_id: kindId }] = Array.from(ours)
    const ownKind = await refusal(() =>
      inOrg(OTHER_ORG, () =>
        db.execute(sql`
          insert into drawing_symbol_kinds (organization_id, document_id, version_id, page, position, name, looks, role)
          values (${OTHER_ORG}, ${ids.document}::uuid, ${ids.v2}::uuid, 8, 0, 'Fremd', '', 'counted')`)
      )
    )
    const share = await refusal(() =>
      inOrg(OTHER_ORG, () =>
        db.execute(sql`
          insert into drawing_symbol_group_kinds (group_id, kind_id, organization_id, share)
          values (${groupId}::uuid, ${kindId}::uuid, ${OTHER_ORG}, 0.5)`)
      )
    )
    expect(ownKind).toBe('drawing_symbol_kinds_document_fk')
    expect(share).toMatch(/drawing_symbol_group_kinds_(group|kind)_fk/)
  })

  it('refuses an unknown role, a share above 1 and a name twice by case', async () => {
    const insertKind = (name: string, role: string, position: number) =>
      inOrg(ORG, () =>
        db.execute(sql`
          insert into drawing_symbol_kinds (organization_id, document_id, version_id, page, position, name, looks, role)
          values (${ORG}, ${ids.document}::uuid, ${ids.v2}::uuid, 50, ${position}, ${name}, '', ${role})`)
      )
    expect(await refusal(() => insertKind('Steckdose', 'guessed', 0))).toBe('drawing_symbol_kinds_role_known')
    expect(await refusal(() => insertKind('Steckdose', 'counted', 0))).toBe('accepted')
    expect(await refusal(() => insertKind('steckdose', 'counted', 1))).toBe('uniq_drawing_symbol_kinds_name')
    expect(
      await refusal(() =>
        inOrg(ORG, () =>
          db.execute(sql`
            insert into drawing_symbol_groups (organization_id, document_id, version_id, page, position, fingerprint, nothing_share)
            values (${ORG}, ${ids.document}::uuid, ${ids.v2}::uuid, 50, 0, 'fp', 1.5)`)
        )
      )
    ).toBe('drawing_symbol_groups_nothing_share')
  })
})
