// @disk-inputs: ../../configs/knowledge-packs/at.json, ../../configs/knowledge-packs/eu.json
/**
 * @vitest-environment node
 *
 * An explicit `jurisdiction` on knowledge-search and law-lookup resolves
 * against the released territory records, against a REAL Postgres:
 *
 *   bash scripts/rls-test-db.sh --only bff/agent-api/jurisdiction-door.integration.spec.ts
 *
 * The EU and Austria packs are released through the platform lifecycle, which
 * gives Austria its ten territory records and no source record: the state of
 * office-dev, where the RIS source is built in and no released source carries a
 * `lookup.territory` block. Before the fix the door read territories only from
 * that block and refused every jurisdiction there.
 *
 * Faked, because they are outside the resolution: the signed turn envelope and
 * the backend tool route, which answers what the door sent it.
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'
import { publishedRequest } from '@/lib/base-knowledge/platform/testing/lifecycle'

vi.mock('@/lib/workos/feature-flags', () => ({ isOrgFeatureEnabled: async () => true }))
vi.mock('@/lib/knowledge/service', () => ({
  reingestKnowledgeBaseDocuments: async (names: string[]) => ({ status: 'pending', queued: names, unknown: [], message: '' }),
  getKnowledgeBaseStatus: async () => ({ files: [] }),
}))
vi.mock('@/lib/turns/signed-envelope', () => ({ signedEnvelopeHeaders: async () => ({}) }))

const url = process.env.TEST_DATABASE_URL
const RUN = Date.now().toString(36)
const BACKEND = 'http://localhost:8000'
const OFFICE = `org_jurisdiction_${RUN}`

const pack = (name: string): { countryId: string; title: string; records: unknown[] } =>
  JSON.parse(readFileSync(join(process.cwd(), '..', '..', 'configs', 'knowledge-packs', name), 'utf8'))

const session: AuthorizedSession = {
  userId: `user_jurisdiction_${RUN}`,
  email: 'jurisdiction@example.test',
  name: null,
  accessToken: '',
  organizationId: OFFICE,
  organizationMembershipId: `om_jurisdiction_${RUN}`,
  role: 'member',
  permissions: [],
  featureFlags: null,
}

describe('the jurisdiction door suite is not silently skipped in CI', () => {
  it('has a database to run against', () => {
    if (!process.env.RLS_SUITE_REQUIRED) return
    expect(url, 'TEST_DATABASE_URL is unset while RLS_SUITE_REQUIRED is set').toBeTruthy()
  })
})

describe.skipIf(!url)('an explicit jurisdiction resolves against the released territory records', () => {
  let callBackendOperation: typeof import('./backend-operations').callBackendOperation
  let withPlatformAccess: typeof import('@/lib/db/tenant-context').withPlatformAccess
  let db: ReturnType<typeof import('@/lib/db').getDb>
  const sent: { tool: string; body: { arguments: Record<string, unknown>; knowledge_context?: { gate: { leaves: { territoryId: string; basis: string }[] } } } }[] = []

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    vi.stubEnv('INTERNAL_API_TOKEN', 'a-real-internal-token-for-the-jurisdiction-spec')
    vi.stubEnv('BACKEND_URL', BACKEND)
    vi.stubGlobal('fetch', async (target: string | URL | Request, init?: RequestInit) => {
      const address = typeof target === 'string' ? target : target instanceof URL ? target.href : target.url
      const tool = address.startsWith(`${BACKEND}/v1/internal/tools/`) ? address.slice(`${BACKEND}/v1/internal/tools/`.length) : null
      if (!tool) throw new Error(`no network in this spec: ${address}`)
      sent.push({ tool, body: JSON.parse(String(init?.body)) })
      return Response.json({ tool, result: 'passage' })
    })
    const context = await import('@/lib/db/tenant-context')
    withPlatformAccess = context.withPlatformAccess
    db = (await import('@/lib/db')).getDb()
    callBackendOperation = (await import('./backend-operations')).callBackendOperation
    await context.withTenant({ organizationId: OFFICE }, () =>
      db.execute(sql`INSERT INTO organizations (workos_organization_id, home_country) VALUES (${OFFICE}, 'AT')`),
    )
    const wire = await import('@/lib/base-knowledge/platform/wire')
    for (const name of ['eu.json', 'at.json']) {
      const { countryId, title, records } = pack(name)
      const batches = Array.from({ length: Math.ceil(records.length / wire.MAX_PROPOSED_RECORDS) }, (_, i) =>
        records.slice(i * wire.MAX_PROPOSED_RECORDS, (i + 1) * wire.MAX_PROPOSED_RECORDS),
      )
      const parsed = batches.flatMap((batch) => wire.proposeRecordsBodySchema.parse({ records: batch }).records)
      await publishedRequest({ title, countryId, records: parsed }, { author: 'user_jurisdiction_author', expert: 'user_jurisdiction_expert' })
    }
  })

  afterAll(async () => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    await withPlatformAccess('jurisdiction spec cleanup', async () => {
      await db.execute(sql`DELETE FROM organizations WHERE workos_organization_id = ${OFFICE}`)
    })
  })

  it('releases Austria’s ten territories and no source that names them', async () => {
    const counted = await withPlatformAccess('jurisdiction spec count', async () =>
      db.execute<{ territories: number; sources: number }>(sql`
        SELECT count(*) FILTER (WHERE type = 'territory' AND id LIKE 'AT%')::int AS territories,
          count(*) FILTER (WHERE type = 'source' AND country_id = 'AT')::int AS sources
        FROM knowledge_records WHERE organization_id IS NULL AND head_revision_id IS NOT NULL`),
    )
    expect(counted[0]).toEqual({ territories: 10, sources: 0 })
  })

  it.each([
    ['knowledge-search', { query: 'OIB-RL 2 Fluchtweg' }, 'Wien', 'AT-9'],
    ['knowledge-search', { query: 'OIB-RL 2 Fluchtweg' }, 'AT', 'AT'],
    ['knowledge-search', { query: 'OIB-RL 2 Fluchtweg' }, 'Österreich', 'AT'],
    ['knowledge-search', { query: 'OIB-RL 2 Fluchtweg' }, 'AT-5', 'AT-5'],
    ['law-lookup', { instrument: 'Bauordnung für Wien' }, 'Wien', 'AT-9'],
    ['law-lookup', { instrument: 'Salzburger Baupolizeigesetz' }, 'Salzburg', 'AT-5'],
    ['law-lookup', { instrument: 'Bauproduktegesetz' }, 'AT', 'AT'],
  ] as const)('%s with jurisdiction %s answers, bound to %s', async (name, args, jurisdiction, territoryId) => {
    sent.length = 0
    const result = await callBackendOperation(name, { ...args, jurisdiction }, session, { kind: 'external' })

    expect(result, JSON.stringify(result.body)).toMatchObject({ ok: true, status: 200 })
    expect(sent).toHaveLength(1)
    expect(sent[0]?.body.knowledge_context?.gate.leaves[0]).toMatchObject({ territoryId, basis: 'jurisdiction' })
  })

  it.each(['knowledge-search', 'law-lookup'])('%s refuses a jurisdiction that is no released territory, naming the ones it accepts', async (name) => {
    sent.length = 0
    const result = await callBackendOperation(name, { query: 'Fluchtweg', instrument: 'Bauordnung', jurisdiction: 'Atlantis' }, session, { kind: 'external' })

    expect(result).toMatchObject({ ok: false, status: 400, body: { code: 'invalid_jurisdiction' } })
    const message = (result.body as { error: string }).error
    expect(message).toContain("jurisdiction 'Atlantis' is not a released territory")
    expect(message).toContain('Wien')
    expect(message).toContain('Salzburg')
    expect(sent).toEqual([])
  })
})
