/**
 * @vitest-environment node
 *
 * Which generations a batch of usage already booked, against a REAL Postgres
 * through the restricted runtime role:
 *
 *   scripts/rls-test-db.sh --only bff/budgets/booked-generations.integration.spec.ts
 */

import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const url = process.env.TEST_DATABASE_URL
const STAMP = Date.now()
const ORG = `org_booked_${STAMP}`
const OTHER_ORG = `${ORG}_other`

describe('the booked generations suite is not silently skipped in CI', () => {
  it('has a database to run against', () => {
    if (!process.env.RLS_SUITE_REQUIRED) return
    expect(url, 'TEST_DATABASE_URL is unset while RLS_SUITE_REQUIRED is set').toBeTruthy()
  })
})

describe.skipIf(!url)('bookedGenerations against Postgres', () => {
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let bookedGenerations: typeof import('./booked-generations').bookedGenerations

  async function book(organizationId: string, generationId: string, daysAgo: number): Promise<void> {
    await withTenant({ organizationId }, () =>
      db.execute(sql`
        INSERT INTO llm_usage_events (organization_id, generation_id, created_at)
        VALUES (${organizationId}, ${generationId}, now() - make_interval(days => ${daysAgo}))
      `)
    )
  }

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    withTenant = (await import('@/lib/db/tenant-context')).withTenant
    db = (await import('@/lib/db')).getDb()
    bookedGenerations = (await import('./booked-generations')).bookedGenerations
    await book(ORG, `gen-recent-${STAMP}`, 0)
    await book(ORG, `gen-old-${STAMP}`, 8)
    await book(OTHER_ORG, `gen-other-${STAMP}`, 0)
  })

  afterAll(async () => {
    for (const organizationId of [ORG, OTHER_ORG]) {
      await withTenant({ organizationId }, () => db.execute(sql`DELETE FROM llm_usage_events WHERE organization_id = ${organizationId}`))
    }
  })

  it("finds a generation this organization booked within the window, and none of another organization's", async () => {
    const asked = [`gen-recent-${STAMP}`, `gen-old-${STAMP}`, `gen-other-${STAMP}`, `gen-never-${STAMP}`]

    const booked = await withTenant({ organizationId: ORG }, () => bookedGenerations(ORG, asked))

    expect([...booked]).toEqual([`gen-recent-${STAMP}`])
  })
})
