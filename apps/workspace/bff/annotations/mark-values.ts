import { isMeasureShape, type KeptReading, type PagePoint } from './measure-shapes'
import { randomUUID } from 'node:crypto'
import { v5 as uuidv5 } from 'uuid'
import { UnprocessableError } from '@/lib/api/errors'
import type { AnnotationChanges, AnnotationRecord, NewAnnotationValues } from './repository'
import { findingProblem, type FindingState } from './finding'
import type { MarkMention, UpdateAnnotationRequest } from './types'

export const toMark = (input: {
  page: number
  shape: NewAnnotationValues['shape']
  x: number
  y: number
  w?: number | null
  h?: number | null
  points?: PagePoint[] | null
  reading?: KeptReading | null
  kind: NewAnnotationValues['kind']
  body: string
  mentions?: MarkMention[]
  basis?: string | null
  assigneeUserId?: string | null
  dueOn?: string | null
  finding?: FindingState | null
  findingGroupId?: string
  subject?: string | null
  title?: string | null
  sharedWith?: string[]
}): NewAnnotationValues => ({
  page: input.page,
  shape: input.shape,
  x: input.x,
  y: input.y,
  w: input.shape === 'region' ? (input.w ?? null) : null,
  h: input.shape === 'region' ? (input.h ?? null) : null,
  points: isMeasureShape(input.shape) ? (input.points ?? null) : null,
  reading: isMeasureShape(input.shape) ? (input.reading ?? null) : null,
  kind: input.kind,
  body: input.body,
  mentions: input.mentions ?? [],
  basis: input.basis ?? null,
  assigneeUserId: input.assigneeUserId ?? null,
  dueOn: input.dueOn ?? null,
  ...findingOf(input),
  findingSubject: input.finding ? (input.subject ?? null) : null,
  title: input.title ?? null,
  sharedWith: [...new Set(input.sharedWith ?? [])],
})

export const findingOf = (input: {
  finding?: FindingState | null
  findingGroupId?: string
}): Pick<NewAnnotationValues, 'finding' | 'findingGroupId'> =>
  input.finding
    ? { finding: input.finding, findingGroupId: input.findingGroupId ?? randomUUID() }
    : { finding: null, findingGroupId: null }

export function findingLinkGroupId(organizationId: string, conversationId: string, link: string): string {
  return uuidv5(`grid:finding-link:${organizationId}:${conversationId}:${link.trim().toLowerCase()}`, uuidv5.URL)
}

export function findingChanges(
  existing: Pick<AnnotationRecord, 'shape' | 'finding' | 'findingGroupId'>,
  asked: Pick<UpdateAnnotationRequest, 'finding' | 'findingGroupId'>
): Pick<AnnotationChanges, 'finding' | 'findingGroupId' | 'findingSubject'> {
  if (asked.finding === undefined && asked.findingGroupId === undefined) return {}
  const finding = asked.finding === undefined ? existing.finding : asked.finding
  const problem = findingProblem({ shape: existing.shape, finding, findingGroupId: asked.findingGroupId })
  if (problem) throw new UnprocessableError(`This annotation cannot carry that finding: ${problem}.`, { reason: 'finding-not-here' })
  const changed = findingOf({ finding, findingGroupId: asked.findingGroupId ?? existing.findingGroupId ?? undefined })
  return changed.finding ? changed : { ...changed, findingSubject: null }
}
