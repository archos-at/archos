import { z } from 'zod'
import { isMeasureShape } from './measure-shapes'
import { findingSubject } from './set-aside-wire'

export const FINDING_STATES = ['deviation', 'undecidable', 'met', 'not_read'] as const
export type FindingState = (typeof FINDING_STATES)[number]

export const FINDING_FILTERS = ['all', ...FINDING_STATES] as const
export type FindingFilter = (typeof FINDING_FILTERS)[number]

export const showsUnderFindingFilter = (annotation: { finding?: FindingState | null }, filter: FindingFilter): boolean =>
  filter === 'all' ? annotation.finding !== 'met' : annotation.finding === filter

export const findingFields = {
  finding: z.enum(FINDING_STATES).nullable().optional(),
  findingGroupId: z.guid().optional(),
  subject: findingSubject.optional(),
}

export type FindingInput = {
  shape: string
  finding?: FindingState | null
  findingGroupId?: string
  subject?: string
}

export function findingProblem(input: FindingInput): string | null {
  if (!input.finding) {
    if (input.findingGroupId) return 'a group goes with a finding'
    return input.subject ? 'a subject goes with a finding' : null
  }
  if (isMeasureShape(input.shape)) return 'a finding sits on a point or a region, not on a measurement'
  if (input.finding === 'not_read' && input.shape !== 'region') return 'an area not read is a region'
  return null
}

export const checkFinding = (value: FindingInput, context: z.RefinementCtx) => {
  const problem = findingProblem(value)
  if (problem) context.addIssue({ code: 'custom', message: problem })
}
