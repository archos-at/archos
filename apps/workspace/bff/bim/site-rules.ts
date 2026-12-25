import type { KnowledgeContext } from '@/lib/base-knowledge/context/wire'
import { requirementAtSite, type ReleasedRequirements } from '@/lib/requirements/at-site'
import { requirementRule } from './requirement-rules'
import { ruleBasis, type RuleBasis } from './rule-basis'
import type { RuleDefinition } from './rule-types'
import { BIM_RULES, REQUIREMENT_RULES } from './rules'

export interface SiteRules {
  rules: RuleDefinition[]
  bases: Record<string, RuleBasis>
}

/** The checks as they stand at one site: a requirement read from a released record, the others with their own limits. */
export function rulesAtSite(context: KnowledgeContext | null, released: ReleasedRequirements): SiteRules {
  const fromRecords = REQUIREMENT_RULES.map((rule) => {
    const { site, basis } = requirementAtSite(rule.subject, context, released)
    return { definition: requirementRule(rule, site), basis }
  })
  return {
    rules: [...fromRecords.map(({ definition }) => definition), ...BIM_RULES],
    bases: Object.fromEntries([
      ...fromRecords.map(({ definition, basis }) => [definition.id, basis]),
      ...BIM_RULES.map((rule) => [rule.id, ruleBasis(rule, context)]),
    ]),
  }
}
