import 'server-only'
import { and, eq, inArray, isNotNull, sql, type SQL } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { withTenant } from '@/lib/db/tenant-context'
import { knowledgeRecords, knowledgeRulesetRevisions } from '@/lib/db/schema/knowledge-records'
import { rulesetValuesSchema } from '../wire/ruleset'
import type { RulesetPayloadSchema, RulesetPurpose } from '../wire/vocab'
import type { StoredRuleset } from '../rulesets/select'
import { recordReadable } from './visibility'

export const MAX_RULESETS = 500

const KIND_OF_SCHEMA = {
  'decision_table.v1': 'table',
  'fact_definitions.v1': 'fact_definitions',
  'fact_sources.v1': 'fact_sources',
  'advice_policy.v1': 'advice_policy',
  'terminology.v1': 'terminology',
  'citation_style.v1': 'citation_style',
  'requirement.v1': 'requirement',
} as const satisfies Record<RulesetPayloadSchema, string>

type RulesetRow = typeof knowledgeRulesetRevisions.$inferSelect

const RETIRED_SUBDIVISION_KEYS: ReadonlySet<string> = new Set(['assumedWhenUnstated'])

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

function withoutRetiredKeys(payloadSchema: RulesetRow['payloadSchema'], payload: unknown): unknown {
  if (payloadSchema !== 'fact_definitions.v1' || !isRecord(payload) || !isRecord(payload.subdivisions)) return payload
  const subdivisions = Object.fromEntries(Object.entries(payload.subdivisions).filter(([key]) => !RETIRED_SUBDIVISION_KEYS.has(key)))
  return { ...payload, subdivisions }
}

export function rulesetFromRow(row: RulesetRow): StoredRuleset | null {
  const parsed = rulesetValuesSchema.safeParse({
    purpose: row.purpose,
    territoryIds: row.territoryIds,
    workIds: row.workIds,
    validFrom: row.validFrom,
    validTo: row.validTo,
    basisEditionId: row.basisEditionId,
    body: row.inherits
      ? { kind: 'inherits', inherits: row.inherits }
      : {
          kind: row.payloadSchema ? KIND_OF_SCHEMA[row.payloadSchema] : undefined,
          payloadSchema: row.payloadSchema,
          payload: withoutRetiredKeys(row.payloadSchema, row.payload),
        },
  })
  return parsed.success ? { id: row.recordId, values: parsed.data } : null
}

const SETUP_PURPOSES = ['fact_definitions', 'fact_sources', 'classification'] as const satisfies readonly RulesetPurpose[]

export interface RulesetRead {
  rulesets: StoredRuleset[]
  truncated: boolean
  unreadable: string[]
}

async function rulesetsInForce(organizationId: string, which: SQL | undefined): Promise<RulesetRead> {
  const rows = await withTenant({ organizationId }, () =>
    getDb()
      .select({ body: knowledgeRulesetRevisions })
      .from(knowledgeRecords)
      .innerJoin(
        knowledgeRulesetRevisions,
        eq(knowledgeRulesetRevisions.revisionId, knowledgeRecords.headRevisionId)
      )
      .where(
        and(
          eq(knowledgeRecords.type, 'ruleset'),
          isNotNull(knowledgeRecords.headRevisionId),
          recordReadable('knowledge_records', organizationId),
          which
        )
      )
      .orderBy(knowledgeRecords.id)
      .limit(MAX_RULESETS + 1)
  )
  const rulesets: StoredRuleset[] = []
  const unreadable: string[] = []
  for (const { body } of rows.slice(0, MAX_RULESETS)) {
    const ruleset = rulesetFromRow(body)
    if (ruleset) rulesets.push(ruleset)
    else unreadable.push(body.recordId)
  }
  return { rulesets, unreadable, truncated: rows.length > MAX_RULESETS }
}

export async function readRulesetsInForce(
  organizationId: string,
  query: { purpose: RulesetPurpose; territoryIds: readonly string[] }
): Promise<RulesetRead> {
  if (query.territoryIds.length === 0) return { rulesets: [], unreadable: [], truncated: false }
  return rulesetsInForce(
    organizationId,
    and(
      eq(knowledgeRulesetRevisions.purpose, query.purpose),
      sql`${knowledgeRulesetRevisions.territoryIds} && ${sql.param([...query.territoryIds])}::text[]`
    )
  )
}

export async function readSetupRulesetsInForce(organizationId: string): Promise<RulesetRead> {
  return rulesetsInForce(organizationId, inArray(knowledgeRulesetRevisions.purpose, [...SETUP_PURPOSES]))
}

export async function readRequirementsInForce(organizationId: string, editionIds: readonly string[]): Promise<RulesetRead> {
  if (editionIds.length === 0) return { rulesets: [], unreadable: [], truncated: false }
  return rulesetsInForce(
    organizationId,
    and(eq(knowledgeRulesetRevisions.purpose, 'requirement'), inArray(knowledgeRulesetRevisions.basisEditionId, [...editionIds]))
  )
}
