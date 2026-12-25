import type { BimRuleResult } from './rule-types'

export const hasOpenWork = (result: BimRuleResult): boolean =>
  result.applicable && !result.hint && (result.failed > 0 || result.undecidable > 0)

export function rulesWithOpenWork<T extends BimRuleResult>(results: readonly T[]): T[] {
  return results.filter(hasOpenWork)
}
