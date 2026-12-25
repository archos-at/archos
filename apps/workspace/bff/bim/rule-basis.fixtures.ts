import type { ContextUse, KnowledgeContext } from '@/lib/base-knowledge/context/wire'
import { contextUse } from '@/lib/base-knowledge/context/wire.fixtures'
import type { GateState } from '@/lib/base-knowledge/wire/vocab'
import type { RuleBasis } from './rule-basis'
import { BIM_RULES } from './rules'

export const SETTLED_BASES: Readonly<Record<string, RuleBasis>> = Object.fromEntries(
  BIM_RULES.map((rule) => [rule.id, { kind: 'verdict' } satisfies RuleBasis]),
)

export function contextAt(territoryId: string, gate: GateState, uses: ContextUse[] = []): KnowledgeContext {
  return {
    gate: {
      state: gate,
      reason: null,
      leaves: [{ territoryId, country: territoryId.slice(0, 2), certainty: 'verified', basis: 'project', places: [], entitled: true, coverage: null, municipalLaw: null }],
    },
    packs: [],
    chains: { [territoryId]: [territoryId] },
    date: '2026-11-11',
    procedures: [],
    uses,
    text: null,
    retrieval: { countries: [territoryId.slice(0, 2)] },
    undetermined: [],
  }
}

export const settledContext = (): KnowledgeContext =>
  contextAt('AT-9', 'core', BIM_RULES.map((rule) => contextUse(rule.designation, rule.edition)))
