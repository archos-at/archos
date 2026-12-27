/**
 * @vitest-environment node
 *
 * A generation is booked once per organization, against a REAL Postgres through
 * the restricted runtime role:
 *
 *   scripts/rls-test-db.sh --only bff/budgets/usage-once-per-generation.integration.spec.ts
 */

import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { UsageEventInput } from './usage-recording'

const url = process.env.TEST_DATABASE_URL
const STAMP = Date.now()
const ORG = `org_once_${STAMP}`
const OTHER_ORG = `${ORG}_other`

describe('the once-per-generation suite is not silently skipped in CI', () => {
  it('has a database to run against', () => {
    if (!process.env.RLS_SUITE_REQUIRED) return
    expect(url, 'TEST_DATABASE_URL is unset while RLS_SUITE_REQUIRED is set').toBeTruthy()
  })
})

describe.skipIf(!url)('booking usage against Postgres', () => {
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let recordUsageEvents: typeof import('./usage-recording').recordUsageEvents

  const event = (organizationId: string, generationId: string | null): UsageEventInput => ({
    organizationId,
    userId: 'user_1',
    projectId: null,
    model: 'deepseek/deepseek-v4-flash',
    generationId,
    totalTokens: 100,
    costUsd: '0.01000000',
    costSource: 'usage_field',
    isByok: false,
  })

  const book = (organizationId: string, events: UsageEventInput[]): Promise<number> =>
    withTenant({ organizationId }, () => recordUsageEvents(events))

  async function ledgerOf(organizationId: string): Promise<{ events: number; rolledUp: number; tokens: number }> {
    return withTenant({ organizationId }, async () => {
      const [events] = (await db.execute(
        sql`SELECT count(*)::int AS n FROM llm_usage_events WHERE organization_id = ${organizationId}`
      )) as unknown as Array<{ n: number }>
      const [rollup] = (await db.execute(
        sql`SELECT coalesce(sum(events), 0)::int AS n, coalesce(sum(tokens), 0)::int AS tokens FROM llm_usage_rollups WHERE organization_id = ${organizationId}`
      )) as unknown as Array<{ n: number; tokens: number }>
      return { events: events.n, rolledUp: rollup.n, tokens: rollup.tokens }
    })
  }

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    withTenant = (await import('@/lib/db/tenant-context')).withTenant
    db = (await import('@/lib/db')).getDb()
    recordUsageEvents = (await import('./usage-recording')).recordUsageEvents
  })

  afterAll(async () => {
    for (const organizationId of [ORG, OTHER_ORG]) {
      await withTenant({ organizationId }, async () => {
        await db.execute(sql`DELETE FROM llm_usage_events WHERE organization_id = ${organizationId}`)
        await db.execute(sql`DELETE FROM llm_usage_rollups WHERE organization_id = ${organizationId}`)
      })
    }
    await (await import('@/lib/db')).closeDb()
  })

  it('books one of two identical batches that arrive at the same moment, and counts its spend once', async () => {
    const batch = [event(ORG, `gen-a-${STAMP}`), event(ORG, `gen-b-${STAMP}`)]

    const recorded = await Promise.all([book(ORG, batch), book(ORG, batch), book(ORG, batch)])

    expect(recorded.reduce((sum, n) => sum + n, 0)).toBe(2)
    expect(await ledgerOf(ORG)).toEqual({ events: 2, rolledUp: 2, tokens: 200 })
  })

  it('books nothing of a batch sent again later, and still books what is new in it', async () => {
    const recorded = await book(ORG, [event(ORG, `gen-a-${STAMP}`), event(ORG, `gen-c-${STAMP}`)])

    expect(recorded).toBe(1)
    expect(await ledgerOf(ORG)).toEqual({ events: 3, rolledUp: 3, tokens: 300 })
  })

  it('books a generation one batch carries twice once, and every event without an id', async () => {
    const recorded = await book(ORG, [event(ORG, `gen-d-${STAMP}`), event(ORG, `gen-d-${STAMP}`), event(ORG, null), event(ORG, null)])

    expect(recorded).toBe(3)
    expect(await ledgerOf(ORG)).toEqual({ events: 6, rolledUp: 6, tokens: 600 })
  })

  it('books the same generation id for another organization: the id is unique within one', async () => {
    expect(await book(OTHER_ORG, [event(OTHER_ORG, `gen-a-${STAMP}`)])).toBe(1)
    expect(await ledgerOf(OTHER_ORG)).toEqual({ events: 1, rolledUp: 1, tokens: 100 })
  })
})
