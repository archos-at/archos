/**
 * @vitest-environment node
 *
 * A person's ink against a REAL Postgres (migration 0298, ADR-0211), through the
 * restricted runtime role:
 *
 *   TEST_DATABASE_URL=postgres://app_rw@host:port/app \
 *     npx vitest run bff/person-inks/repository.integration.spec.ts
 */

import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

const url = process.env.TEST_DATABASE_URL
const STAMP = Date.now()
const ORG = `org_inks_${STAMP}`
const CROWD = `${ORG}_crowd`
const SAME = `${ORG}_same`
const OTHER = `${ORG}_other`

describe.skipIf(!url)('person inks against Postgres', () => {
  let repo: typeof import('./repository')
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let withPlatformAccess: typeof import('@/lib/db/tenant-context').withPlatformAccess
  let db: ReturnType<typeof import('@/lib/db').getDb>

  const seed = (organizationId: string, personId: string, ink: number) =>
    withTenant({ organizationId }, () =>
      db.execute(sql`INSERT INTO person_inks (organization_id, person_id, ink) VALUES (${organizationId}, ${personId}, ${ink})`)
    )
  const inksOf = async (organizationId: string, people: string[]) => {
    const inks = await repo.assignInks(organizationId, people)
    return people.map((person) => inks.get(person))
  }

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    const context = await import('@/lib/db/tenant-context')
    withTenant = context.withTenant
    withPlatformAccess = context.withPlatformAccess
    db = (await import('@/lib/db')).getDb()
    repo = await import('./repository')
  })

  afterAll(async () => {
    await withPlatformAccess('person inks spec cleanup', () =>
      db.execute(sql`DELETE FROM person_inks WHERE organization_id IN (${ORG}, ${CROWD}, ${SAME}, ${OTHER})`)
    )
  })

  it('gives each newcomer the least-used ink, ties to the lowest, in the order they joined', async () => {
    await seed(ORG, 'user_a', 0)
    await seed(ORG, 'user_b', 0)
    await seed(ORG, 'user_c', 1)

    expect(await inksOf(ORG, ['user_d'])).toEqual([2])
    expect(await inksOf(ORG, ['user_e', 'user_f', 'user_g', 'user_h', 'user_i'])).toEqual([3, 4, 5, 6, 7])
    expect(await inksOf(ORG, ['user_j', 'guest_00000000-0000-4000-8000-000000000001'])).toEqual([1, 2])
  })

  it('never gives a person a second ink, and the runtime role cannot change one', async () => {
    expect(await inksOf(ORG, ['user_d', 'user_a'])).toEqual([2, 0])
    await expect(
      withTenant({ organizationId: ORG }, () =>
        db.execute(sql`UPDATE person_inks SET ink = 5 WHERE organization_id = ${ORG} AND person_id = 'user_d'`)
      )
    ).rejects.toThrow()
    expect(await inksOf(ORG, ['user_d'])).toEqual([2])
  })

  it('hands eight people who arrive at once eight different inks', async () => {
    const people = Array.from({ length: 8 }, (_, index) => `user_crowd_${index}`)
    const inks = await Promise.all(people.map((person) => repo.assignInks(CROWD, [person])))
    const given = people.map((person, index) => inks[index].get(person))
    expect(new Set(given)).toEqual(new Set([0, 1, 2, 3, 4, 5, 6, 7]))
    expect(await inksOf(CROWD, people)).toEqual(given)
  })

  it('gives one person asked for at once from many places one ink', async () => {
    const inks = await Promise.all(Array.from({ length: 6 }, () => repo.assignInks(SAME, ['user_one'])))
    expect(new Set(inks.map((ink) => ink.get('user_one')))).toEqual(new Set([0]))
    const rows = await withTenant({ organizationId: SAME }, () =>
      db.execute(sql`SELECT count(*)::int AS n FROM person_inks WHERE organization_id = ${SAME}`)
    )
    expect(rows).toEqual([{ n: 1 }])
  })

  it('counts only its own organization, and the office key holds the viewer', async () => {
    expect(await inksOf(OTHER, ['user_a'])).toEqual([0])
    expect(await repo.officeInks(OTHER, 'user_viewer')).toEqual({ user_a: 0, user_viewer: 1 })
    expect(await repo.personInk(OTHER, 'user_viewer')).toBe(1)
  })
})
