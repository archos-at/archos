import type { BimHealth, BimIssue, BimIssueSeverity } from './validate'

export const ERROR_FREE_MINIMUM_SCORE = 70

const DEDUCTION_ON_ALL_ELEMENTS: Record<BimIssueSeverity, number> = { error: 30, warning: 5, info: 1 }

type ScoredIssue = Pick<BimIssue, 'severity' | 'count' | 'total'>

function deduction({ severity, count, total }: ScoredIssue): number {
  const affectedShare = total ? Math.min(1, count / total) : 1
  return DEDUCTION_ON_ALL_ELEMENTS[severity] * affectedShare
}

export function healthScore(issues: readonly ScoredIssue[]): number {
  const hasError = issues.some((issue) => issue.severity === 'error')
  const [lowest, highest] = hasError ? [0, ERROR_FREE_MINIMUM_SCORE - 1] : [ERROR_FREE_MINIMUM_SCORE, 100]
  const deducted = issues.reduce((sum, issue) => sum + deduction(issue), 0)
  return Math.max(lowest, Math.floor(highest - deducted))
}

export function withCurrentHealthScore<T extends { health: BimHealth | null }>(storedSummary: T): T {
  const { health } = storedSummary
  return health ? { ...storedSummary, health: { ...health, score: healthScore(health.issues) } } : storedSummary
}
