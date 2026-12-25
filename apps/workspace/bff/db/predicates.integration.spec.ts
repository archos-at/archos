/**
 * @vitest-environment node
 */
import { and, eq, inArray, not, or, sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { deletionQueue } from './schema/deletion-queue'
import { documents } from './schema/documents'
import { atInstant, calendarDayOf, isNotTrue } from './predicates'

const url = process.env.TEST_DATABASE_URL
const ORG = 'org_predicates'
const READ_AT = '2026-12-06T08:15:30.857705Z'

describe.skipIf(!url)('predicates and drizzle’s own SQL, against Postgres', () => {
  let db: ReturnType<typeof import('./index').getDb>
  let context: typeof import('./tenant-context')
  const asPlatform = <T>(run: () => Promise<T>) => context.withPlatformAccess('test', run)

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    context = await import('./tenant-context')
    db = (await import('./index')).getDb()
    await asPlatform(async () => {
      await db.execute(sql`INSERT INTO organizations (workos_organization_id, display_name) VALUES (${ORG}, ${ORG})`)
      await db.execute(sql`
        INSERT INTO documents (organization_id, created_by, filename, file_id, collection_name, status, scope, updated_at)
        SELECT ${ORG}, 'user_1', 'Plan ' || n || '.pdf', gen_random_uuid(), 'shelf', 'uploaded', 'office_shelf', ${READ_AT}::timestamptz
        FROM generate_series(1, 2) n`)
    })
  })

  afterAll(async () => {
    await (await import('./index')).closeDb()
  })

  const names = (where: ReturnType<typeof sql> | undefined) =>
    asPlatform(async () =>
      (await db.select({ name: documents.filename }).from(documents).where(and(eq(documents.organizationId, ORG), where)))
        .map((row) => row.name)
        .sort()
    )

  it('keeps the rows a negated condition is NULL for, which not() drops', async () => {
    const quarantined = or(sql`false`, inArray(documents.screeningOutcome, ['quarantined'])) ?? sql`false`
    expect(await names(not(quarantined))).toEqual([])
    expect(await names(isNotTrue(quarantined))).toEqual(['Plan 1.pdf', 'Plan 2.pdf'])
  })

  it('finds a time the database wrote by the Date read from it, which eq() does not', async () => {
    const [row] = await asPlatform(() => db.select({ at: documents.updatedAt }).from(documents).where(eq(documents.organizationId, ORG)).limit(1))
    expect(await names(eq(documents.updatedAt, row!.at))).toEqual([])
    expect(await names(atInstant(documents.updatedAt, row!.at))).toEqual(['Plan 1.pdf', 'Plan 2.pdf'])
  })

  it('puts an instant on the calendar day its zone’s clocks show', async () => {
    const justAfterMidnightInVienna = sql`'2026-12-23T23:12:00Z'::timestamptz`
    const [row] = await asPlatform(() =>
      db
        .select({ vienna: calendarDayOf(justAfterMidnightInVienna, 'Europe/Vienna'), utc: calendarDayOf(justAfterMidnightInVienna, 'UTC') })
        .from(documents)
        .where(eq(documents.organizationId, ORG))
        .limit(1)
    )
    expect(row).toEqual({ vienna: '2026-12-24', utc: '2026-12-23' })
  })

  it('binds an outer column inside a selected subquery to the outer row', async () => {
    const rows = await asPlatform(() =>
      db
        .select({ others: sql<number>`(SELECT count(*)::int FROM documents d WHERE d.organization_id = ${ORG} AND d.id <> ${documents.id})` })
        .from(documents)
        .where(eq(documents.organizationId, ORG))
    )
    expect(rows).toEqual([{ others: 1 }, { others: 1 }])
  })

  it('names the database’s reason in the error a failed query throws', async () => {
    const orphan = () =>
      asPlatform(() =>
        db.insert(deletionQueue).values({ entityType: 'folder', status: 'lost' as 'pending', entityId: 'x', organizationId: ORG, displayName: 'x', requestedBy: 'u', purgeAfter: new Date() })
      )
    await expect(orphan()).rejects.toThrow(/^Failed query: .*violates check constraint/)
  })
})
