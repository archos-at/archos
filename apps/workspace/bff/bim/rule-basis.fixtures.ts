import type { ContextUse, KnowledgeContext } from '@/lib/base-knowledge/context/wire'
import { contextUse } from '@/lib/base-knowledge/context/wire.fixtures'
import type { GateState } from '@/lib/base-knowledge/wire/vocab'
import type { RuleBasis } from './rule-basis'
import type { StoredRuleset } from '@/lib/base-knowledge/rulesets/select'
import { rulesetValuesSchema } from '@/lib/base-knowledge/wire/ruleset'
import { requirementSchema, type RequirementInput } from '@/lib/base-knowledge/wire/requirement'
import type { ReleasedRequirements } from '@/lib/requirements/at-site'
import { requirementRule } from './requirement-rules'
import type { RuleDefinition } from './rule-types'
import { BIM_RULES, REQUIREMENT_RULES } from './rules'

/** Limits no edition states: a test that passes on them proves the check reads the record. */
export const INVENTED_STAIRS: RequirementInput = {
  subject: 'stair_flight',
  clause: '7.1',
  statements: [
    { clause: '7.1', force: 'required', quote: 'Twice the riser plus the going is 60 cm ± 4 cm.', limits: [{ of: { stair_riser_cm: 2, stair_going_cm: 1 }, target: 60, tolerance: 4 }] },
    { case: 'Public stairs', clause: 'Table 9', force: 'required', quote: '| Public stairs | 16 | 30 |', limits: [{ of: { stair_riser_cm: 1 }, max: 16 }, { of: { stair_going_cm: 1 }, min: 30 }] },
    { case: 'Private stairs', clause: 'Table 9', force: 'required', quote: '| Private stairs | 19,5 | 22 |', limits: [{ of: { stair_riser_cm: 1 }, max: 19.5 }, { of: { stair_going_cm: 1 }, min: 22 }] },
  ],
  exceptions: [{ clause: '7.8', quote: 'Stands may depart from point 7.1.' }],
}

export const INVENTED_ROOMS: RequirementInput = {
  subject: 'habitable_room',
  clause: '5.2',
  statements: [
    { case: 'Rooms of dwellings', clause: '5.2.1', force: 'sufficient', quote: 'Rooms of dwellings comply in any case at a clear height of 2,50 m.', limits: [{ of: { room_clear_height_m: 1 }, min: 2.5 }] },
    { case: 'Rooms of small houses', clause: '5.2.2', force: 'sufficient', quote: 'Rooms of small houses comply in any case at a clear height of 2,30 m.', limits: [{ of: { room_clear_height_m: 1 }, min: 2.3 }] },
  ],
  exceptions: [{ clause: '5.2.5', quote: 'Beams may lie lower in places.' }],
}

const INVENTED = { stair_flight: INVENTED_STAIRS, habitable_room: INVENTED_ROOMS }

export const released = (...rulesets: StoredRuleset[]): ReleasedRequirements => ({ rulesets, complete: true })

export const STAIR_DESIGNATION = 'Stair guideline'
export const STAIR_EDITION = 'Edition 7'

export function requirementRuleset(requirement: RequirementInput = INVENTED_STAIRS, overrides: { id?: string; editionId?: string; territoryIds?: string[] } = {}): StoredRuleset {
  return {
    id: overrides.id ?? 'ruleset:stairs',
    values: rulesetValuesSchema.parse({
      purpose: 'requirement',
      territoryIds: overrides.territoryIds ?? ['AT-9'],
      validFrom: '2020-01-01',
      basisEditionId: overrides.editionId ?? `edition:${STAIR_DESIGNATION}:${STAIR_EDITION}`,
      body: { kind: 'requirement', payloadSchema: 'requirement.v1', payload: requirement },
    }),
  }
}

export const SETTLED_RULES: readonly RuleDefinition[] = [
  ...REQUIREMENT_RULES.map((rule) =>
    requirementRule(rule, { designation: STAIR_DESIGNATION, edition: STAIR_EDITION, requirement: requirementSchema.parse(INVENTED[rule.subject]) }),
  ),
  ...BIM_RULES,
]

export const SETTLED_BASES: Readonly<Record<string, RuleBasis>> = Object.fromEntries(
  SETTLED_RULES.map((rule) => [rule.id, { kind: 'verdict' } satisfies RuleBasis]),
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
