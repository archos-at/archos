import { hasOpenWork, type BimRuleResultWithConfirmation } from '@/lib/bim/rules'

export const RULE_STANDINGS = ['failing', 'undecidable', 'hint', 'confirmed', 'passing', 'notApplicable', 'noElements'] as const
export type RuleStanding = (typeof RULE_STANDINGS)[number]

const OPEN: ReadonlySet<RuleStanding> = new Set(['failing', 'undecidable', 'hint'])
export const isOpenStanding = (standing: RuleStanding): boolean => OPEN.has(standing)

/** Where a rule belongs in the check. Only a confirmation of this very revision settles open work, and it never makes the rule a passing one. */
export function ruleStanding(rule: BimRuleResultWithConfirmation): RuleStanding {
  if (!rule.applicable) return 'notApplicable'
  if (rule.passed + rule.failed + rule.undecidable === 0) return 'noElements'
  if (rule.hint) return 'hint'
  if (hasOpenWork(rule) && rule.confirmation && !rule.confirmationStale) return 'confirmed'
  if (rule.failed > 0) return 'failing'
  return rule.undecidable > 0 ? 'undecidable' : 'passing'
}

export function groupRules(
  rules: readonly BimRuleResultWithConfirmation[]
): Record<RuleStanding, BimRuleResultWithConfirmation[]> {
  const groups = Object.fromEntries(RULE_STANDINGS.map((standing) => [standing, []])) as unknown as Record<
    RuleStanding,
    BimRuleResultWithConfirmation[]
  >
  for (const rule of rules) groups[ruleStanding(rule)].push(rule)
  return groups
}
