import type { BimHighlightStatus } from './model-index'
import type { BimModelView } from './model-link'

/** What the agent said about a set of elements in an answer: its words and its verdict. */
export interface JudgedGroup {
  id: string
  label: string
  status: BimHighlightStatus
  globalIds: readonly string[]
  total: number
  ruleId: string | null
  /** The value the answer states for these elements; without one the reading of the model stands. */
  value: string | null
}

const ORDER: readonly BimHighlightStatus[] = ['fail', 'warning', 'info', 'pass']

/** The judgement a handed view carries. Marks without words, or none of them a verdict, only show something. */
export function judgementIn({ highlights = [] }: BimModelView): JudgedGroup[] {
  if (!highlights.some(({ label, status }) => label && status !== 'info')) return []
  return highlights
    .flatMap(({ label, status, globalIds, total, ruleId, value }, index) => (label ? [{ id: `judged-${index}`, label, status, globalIds, total: total ?? globalIds.length, ruleId: ruleId ?? null, value: value ?? null }] : []))
    .sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status))
}

export const isSameJudgement = (one: readonly JudgedGroup[], other: readonly JudgedGroup[]): boolean => JSON.stringify(one) === JSON.stringify(other)
