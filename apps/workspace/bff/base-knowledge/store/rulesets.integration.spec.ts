// @disk-inputs: ../../configs/knowledge-packs/at-setup.json
/**
 * @vitest-environment node
 *
 * Rulesets against a REAL Postgres (migration 0204, ADR-0166), through the
 * restricted runtime role:
 *
 *   bash scripts/rls-test-db.sh --only bff/base-knowledge/store/rulesets.integration.spec.ts
 *
 * What the SQL must hold: an office reads its own ruleset in force and another
 * office reads none of it (with a positive control); a platform ruleset only once
 * released to an entitled office (0205); a proposal without a head
 * does not count; a body is never updated; a row that is both a table and a
 * deferral, or a table for a purpose with no table schema, is refused by the
 * database itself; a tenant never writes a platform ruleset. And end to end,
 * E32 decided from a stored synthetic ruleset. Since 0207, a setup record
 * (`fact_definitions.v1`, `fact_sources.v1`) under its own purpose only.
 */

import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { approveSeededRequest } from '../platform/testing/lifecycle'
import type { RulesetValuesInput } from '../wire/ruleset'
import { insertOfficeRuleset } from './testing/office-ruleset'

const url = process.env.TEST_DATABASE_URL
const ORG = `org_rs_${Date.now()}`
const OTHER_ORG = `${ORG}_other`
const E32_ORG = `${ORG}_e32`
const CONTEXT = { createdBy: 'user_rs', provenance: { proposedBy: 'person' as const } }

const BERLIN: RulesetValuesInput = {
  purpose: 'competence',
  territoryIds: ['DE-BE'],
  validFrom: '2020-01-01',
  body: {
    kind: 'table',
    payloadSchema: 'decision_table.v1',
    payload: {
      inputs: [{ key: 'city_district', type: 'code' }],
      output: { type: 'bodies' },
      rows: [
        {
          id: 'mitte',
          when: { '===': [{ var: 'city_district' }, 'DE:test:berlin-mitte'] },
          then: { bodies: [{ authorityId: 'authority:test:bezirksamt-mitte', role: 'decides' }] },
        },
      ],
      otherwise: { undetermined: true },
      examples: [{ facts: {}, expect: { undeterminedBy: ['city_district'] } }],
    },
  },
}

describe.skipIf(!url)('rulesets against Postgres', () => {
  let store: typeof import('./rulesets')
  let select: typeof import('../rulesets/select')
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let withPlatformAccess: typeof import('@/lib/db/tenant-context').withPlatformAccess
  let db: ReturnType<typeof import('@/lib/db').getDb>

  const as = <T>(organizationId: string, run: () => Promise<T>): Promise<T> =>
    withTenant({ organizationId, userId: null }, run)
  const competence = (organizationId: string) =>
    store.readRulesetsInForce(organizationId, {
      purpose: 'competence',
      territoryIds: ['DE-BE', 'DE'],
    })

  async function rawBody(organizationId: string, columns: string) {
    const recordId = `ruleset_${randomUUID()}`
    const revisionId = randomUUID()
    return as(organizationId, () =>
      db.transaction(async (tx) => {
        await tx.execute(
          sql`INSERT INTO knowledge_records (id, organization_id, type, created_by) VALUES (${recordId}, ${organizationId}, 'ruleset', 'user_rs')`
        )
        await tx.execute(
          sql`INSERT INTO knowledge_revisions (revision_id, record_id, record_type, organization_id, created_by) VALUES (${revisionId}, ${recordId}, 'ruleset', ${organizationId}, 'user_rs')`
        )
        await tx.execute(
          sql.raw(
            `INSERT INTO knowledge_ruleset_revisions (revision_id, record_id, organization_id, territory_ids, valid_from, ${columns.split('|')[0]}) ` +
              `VALUES ('${revisionId}', '${recordId}', '${organizationId}', ARRAY['DE-BE'], '2020-01-01', ${columns.split('|')[1]})`
          )
        )
      })
    )
  }

  const refusedBy = (write: Promise<unknown>) =>
    write.then(
      () => null,
      (error: { cause?: { constraint_name?: string; constraint?: string } }) =>
        error.cause?.constraint_name ?? error.cause?.constraint ?? null
    )

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    const context = await import('@/lib/db/tenant-context')
    withTenant = context.withTenant
    withPlatformAccess = context.withPlatformAccess
    db = (await import('@/lib/db')).getDb()
    store = await import('./rulesets')
    select = await import('../rulesets/select')
  })

  afterAll(async () => {
    for (const organizationId of [ORG, OTHER_ORG, E32_ORG, `${ORG}_cap`]) {
      await as(organizationId, () =>
        db.execute(
          sql`DELETE FROM knowledge_records WHERE organization_id = ${organizationId} AND type = 'ruleset'`
        )
      )
    }
  })

  it('an office reads its ruleset in force; another office reads none of it', async () => {
    const id = await insertOfficeRuleset(ORG, BERLIN, { ...CONTEXT, inForce: true })
    const own = await competence(ORG)
    expect(own.rulesets.map((ruleset) => ruleset.id)).toContain(id)
    expect(own.unreadable).toEqual([])
    expect((await competence(OTHER_ORG)).rulesets.map((ruleset) => ruleset.id)).not.toContain(id)
  })

  it('decides E32 from the stored ruleset: Berlin-Mitte gives Bezirksamt Mitte', async () => {
    await insertOfficeRuleset(E32_ORG, BERLIN, { ...CONTEXT, inForce: true })
    const read = await competence(E32_ORG)
    expect(read).toMatchObject({ unreadable: [], truncated: false })
    const result = select.decide(
      read.rulesets,
      { purpose: 'competence', chain: ['DE:test:berlin-mitte', 'DE-BE', 'DE'], on: '2026-11-10' },
      { city_district: 'DE:test:berlin-mitte' }
    )
    expect(result).toMatchObject({
      status: 'decided',
      then: { bodies: [{ authorityId: 'authority:test:bezirksamt-mitte', role: 'decides' }] },
    })
  })

  it('an office reads a platform ruleset once it is released and the office is entitled, never before', async () => {
    const recordId = `ruleset_${randomUUID()}`
    const revisionId = randomUUID()
    const requestId = randomUUID()
    const territory = `DE:test:platform-${Date.now()}`
    const payload = JSON.stringify(BERLIN.body.kind === 'table' ? BERLIN.body.payload : {})
    await withPlatformAccess('rulesets spec platform row', () =>
      db.transaction(async (tx) => {
        await tx.execute(
          sql`INSERT INTO knowledge_change_requests (id, title, country_id, created_by) VALUES (${requestId}, 'ruleset spec', 'DE', 'platform')`
        )
        await tx.execute(
          sql`INSERT INTO knowledge_records (id, organization_id, type, country_id, created_by) VALUES (${recordId}, NULL, 'ruleset', 'DE', 'platform')`
        )
        await tx.execute(
          sql`INSERT INTO knowledge_revisions (revision_id, record_id, record_type, organization_id, created_by, change_request_id) VALUES (${revisionId}, ${recordId}, 'ruleset', NULL, 'platform', ${requestId})`
        )
        await tx.execute(sql`INSERT INTO knowledge_ruleset_revisions (revision_id, record_id, organization_id, purpose, territory_ids, valid_from, payload_schema, payload)
          VALUES (${revisionId}, ${recordId}, NULL, 'competence', ARRAY[${territory}], '2020-01-01', 'decision_table.v1', ${payload}::jsonb)`)
      })
    )
    const read = () =>
      store.readRulesetsInForce(ORG, { purpose: 'competence', territoryIds: [territory] })
    expect((await read()).rulesets).toEqual([])
    await withPlatformAccess('rulesets spec platform release', () =>
      db.transaction(async (tx) => {
        await approveSeededRequest(tx, requestId, [revisionId], 'reviewer')
        await tx.execute(sql`INSERT INTO knowledge_release_moves (record_id, channel, action, to_revision_id, change_request_id, released_by, decision_source)
          VALUES (${recordId}, 'stable', 'publish', ${revisionId}, ${requestId}, 'platform', 'app')`)
        await tx.execute(sql`UPDATE knowledge_records SET head_revision_id = ${revisionId} WHERE id = ${recordId}`)
      })
    )
    expect((await read()).rulesets).toEqual([])
    await withPlatformAccess('rulesets spec entitlement', () =>
      db.execute(sql`INSERT INTO organization_countries (organization_id, country_id, entitled_by, decision_source) VALUES (${ORG}, 'DE', 'platform', 'app')`)
    )
    expect((await read()).rulesets.map((ruleset) => ruleset.id)).toEqual([recordId])
    await withPlatformAccess('rulesets spec platform cleanup', async () => {
      await db.execute(sql`DELETE FROM organization_countries WHERE organization_id = ${ORG}`)
      await db.execute(sql`DELETE FROM knowledge_records WHERE id = ${recordId}`)
    })
  })

  it('reports a read past the cap as truncated, and returns no more than the cap', async () => {
    const organizationId = `${ORG}_cap`
    const territory = `DE:test:cap-${Date.now()}`
    for (let index = 0; index <= store.MAX_RULESETS; index += 1) {
      await insertOfficeRuleset(
        organizationId,
        { ...BERLIN, territoryIds: [territory] },
        { ...CONTEXT, inForce: true }
      )
    }
    const read = await store.readRulesetsInForce(organizationId, {
      purpose: 'competence',
      territoryIds: [territory],
    })
    expect(read.truncated).toBe(true)
    expect(read.rulesets).toHaveLength(store.MAX_RULESETS)
  }, 60_000)

  it('a proposal without a head does not count', async () => {
    const id = await insertOfficeRuleset(
      ORG,
      { ...BERLIN, territoryIds: ['DE-HH'] },
      { ...CONTEXT, inForce: false }
    )
    const read = await store.readRulesetsInForce(ORG, {
      purpose: 'competence',
      territoryIds: ['DE-HH'],
    })
    expect(read.rulesets.map((ruleset) => ruleset.id)).not.toContain(id)
  })

  it('never updates a body', async () => {
    await insertOfficeRuleset(ORG, BERLIN, { ...CONTEXT, inForce: true })
    await expect(
      as(ORG, () =>
        db.execute(
          sql`UPDATE knowledge_ruleset_revisions SET valid_from = '2021-01-01' WHERE organization_id = ${ORG}`
        )
      )
    ).rejects.toThrow()
  })

  it('refuses in SQL a row that is a table and a deferral, or a table for a purpose without a table schema', async () => {
    expect(
      await refusedBy(
        rawBody(
          ORG,
          `purpose, inherits, payload_schema, payload|'competence', 'parent', 'decision_table.v1', '{}'::jsonb`
        )
      )
    ).toBe('knowledge_ruleset_revisions_table_or_inherits')
    expect(
      await refusedBy(
        rawBody(
          ORG,
          `purpose, payload_schema, payload|'terminology', 'decision_table.v1', '{}'::jsonb`
        )
      )
    ).toBe('knowledge_ruleset_revisions_table_purpose')
    await expect(
      rawBody(ORG, `purpose, inherits|'reference_date', 'parent'`)
    ).resolves.toBeUndefined()
  })

  it('stores a setup record and reads it back as written (migration 0207, ADR-0169)', async () => {
    const sources = (await import('@/lib/project-intake/at-setup.fixtures')).AT_FACT_SOURCES_VALUES as RulesetValuesInput
    const recordId = await insertOfficeRuleset(ORG, sources, { ...CONTEXT, inForce: true })
    const read = await store.readRulesetsInForce(ORG, { purpose: 'fact_sources', territoryIds: ['AT'] })
    expect(read.unreadable).toEqual([])
    const stored = read.rulesets.find((ruleset) => ruleset.id === recordId)
    const { rulesetValuesSchema } = await import('../wire/ruleset')
    expect(stored?.values).toEqual(rulesetValuesSchema.parse(sources))
  })

  const editionRecord = async (): Promise<string> => {
    const id = `edition:${randomUUID()}`
    await as(ORG, () => db.execute(sql`INSERT INTO knowledge_records (id, organization_id, type, created_by) VALUES (${id}, ${ORG}, 'edition', 'user_rs')`))
    return id
  }

  it('reads a requirement by the edition it names, for its own office only (migration 0379)', async () => {
    const { requirementRuleset } = await import('@/lib/bim/rule-basis.fixtures')
    const [edition, other] = [await editionRecord(), await editionRecord()]
    const { values } = requirementRuleset(undefined, { editionId: edition })
    const recordId = await insertOfficeRuleset(ORG, values, { ...CONTEXT, inForce: true })
    const read = async (organizationId: string, editionId: string) =>
      (await store.readRequirementsInForce(organizationId, [editionId])).rulesets
    expect(await read(ORG, edition)).toEqual([{ id: recordId, values }])
    expect(await read(ORG, other)).toEqual([])
    expect(await read(OTHER_ORG, edition)).toEqual([])
  })

  it('refuses in SQL a requirement under another purpose, or one that names no edition', async () => {
    for (const columns of [
      `purpose, basis_edition_id, payload_schema, payload|'terminology', '${await editionRecord()}', 'requirement.v1', '{}'::jsonb`,
      `purpose, payload_schema, payload|'requirement', 'requirement.v1', '{}'::jsonb`,
    ]) {
      expect(await refusedBy(rawBody(ORG, columns))).toBe('knowledge_ruleset_revisions_requirement_purpose')
    }
  })

  it('refuses in SQL a setup record under another purpose', async () => {
    expect(
      await refusedBy(rawBody(ORG, `purpose, payload_schema, payload|'classification', 'fact_sources.v1', '{}'::jsonb`))
    ).toBe('knowledge_ruleset_revisions_setup_purpose')
    expect(
      await refusedBy(rawBody(ORG, `purpose, payload_schema, payload|'fact_sources', 'fact_definitions.v1', '{}'::jsonb`))
    ).toBe('knowledge_ruleset_revisions_setup_purpose')
    expect(await refusedBy(rawBody(ORG, `purpose, payload_schema, payload|'fact_sources', 'fact_sources.v2', '{}'::jsonb`))).toBe(
      'knowledge_ruleset_revisions_schema_known'
    )
    await expect(rawBody(ORG, `purpose, payload_schema, payload|'fact_definitions', 'fact_definitions.v1', '{}'::jsonb`)).resolves.toBeUndefined()
  })

  it('never lets a tenant write a platform ruleset', async () => {
    const recordId = `ruleset_${randomUUID()}`
    await expect(
      as(ORG, () =>
        db.execute(
          sql`INSERT INTO knowledge_records (id, organization_id, type, created_by) VALUES (${recordId}, NULL, 'ruleset', 'user_rs')`
        )
      )
    ).rejects.toThrow()
    const leftover = await withPlatformAccess('rulesets spec residue', () =>
      db.execute<{ n: number }>(
        sql`SELECT count(*)::int AS n FROM knowledge_records WHERE id = ${recordId}`
      )
    )
    expect(Number(leftover[0].n)).toBe(0)
  })
})
