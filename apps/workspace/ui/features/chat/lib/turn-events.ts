import {
  ANSWER_DEGRADED_REASONS,
  type AnswerDegradedReason,
  type StoredAction,
  type StoredThinkingStep,
} from '@/lib/conversations/message-provenance'
import { stepEventLiveText, type StepEventTranslator } from './turn-event-keys'
import { openModelWeighing } from './open-model-words'
import { ownSteps, subagentsAtWork } from './subagents'
import { workParts } from './work-sentence'
import { isConnectorStep } from './workspace-operations'

type LiveStep = Pick<StoredThinkingStep, 'turnEvent' | 'kind' | 'action' | 'scope' | 'isComplete' | 'subagentRunId'> &
  Partial<Pick<StoredThinkingStep, 'id'>>

const isAction = (step: LiveStep): boolean => step.kind === 'action' && Boolean(step.action) && step.scope !== 'deep'

const weighingLine = ({ action }: LiveStep, t: StepEventTranslator): string => {
  const words = action && openModelWeighing(t, action)
  return words ? `${words} …` : t('thinking.evaluating')
}

const actionLine = (step: LiveStep, t: StepEventTranslator): string | null => {
  if (!step.action) return null
  const parts = workParts(t, step.action)
  const line = [parts.verb, parts.object].filter(Boolean).join(' ')
  return line ? `${line} …` : null
}

const runningStep = (steps: readonly LiveStep[]): LiveStep | undefined =>
  steps.findLast((step) => isAction(step) && !step.isComplete)

export const runningConnectorCall = (steps: readonly LiveStep[]): StoredAction | null => {
  const action = runningStep(steps)?.action
  return action && isConnectorStep(action) ? action : null
}

const lineOf = (steps: readonly LiveStep[], t: StepEventTranslator, question: string | null): string | null => {
  const running = runningStep(steps)
  const line = running && actionLine(running, t)
  if (line) return line
  for (let i = steps.length - 1; i >= 0; i -= 1) {
    if (isAction(steps[i])) return weighingLine(steps[i], t)
    const text = stepEventLiveText(steps[i], t, question)
    if (text) return text
  }
  return null
}

export const liveLine = (steps: readonly LiveStep[], t: StepEventTranslator, question: string | null): string | null => {
  if (subagentsAtWork(steps)) return t('thinking.subagents.atWork')
  const own = ownSteps(steps)
  return own.length > 0 && own.at(-1) !== steps.at(-1) ? t('thinking.evaluating') : lineOf(own, t, question)
}

/** The lookup one subagent is at. It stands until the next one begins, so that several lines do not all change twice per lookup. */
export const subagentLine = (steps: readonly LiveStep[], t: StepEventTranslator): string | null => {
  const latest = runningStep(steps) ?? steps.findLast(isAction)
  return latest ? actionLine(latest, t) : null
}

type StatusRow = Pick<StoredThinkingStep, 'kind' | 'slot' | 'detail'>
type Detail = NonNullable<StoredThinkingStep['detail']>

const lastStatusDetail = (steps: readonly StatusRow[], slots: readonly string[]): Detail | null => {
  for (let i = steps.length - 1; i >= 0; i -= 1) {
    const step = steps[i]
    if (step.kind === 'status' && step.slot && slots.includes(step.slot) && step.detail) {
      return step.detail
    }
  }
  return null
}

const stringsOf = (value: Detail[string] | undefined): string[] =>
  Array.isArray(value) ? value.map((item) => item.trim()).filter(Boolean) : []

const countOf = (value: Detail[string] | undefined): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined

export interface ResearchTruncation {
  lastTool?: string
}

const BUDGET_SLOTS: readonly string[] = ['budget', 'budget:input']

export const researchTruncation = (steps: readonly StatusRow[]): ResearchTruncation | null => {
  const detail = lastStatusDetail(steps, BUDGET_SLOTS)
  if (detail?.truncated !== true) return null
  const tools = stringsOf(detail.tools)
  return tools.length > 0 ? { lastTool: tools[tools.length - 1] } : {}
}

export type DeepCutoffReason = 'wall_clock' | 'step_limit'
const DEEP_CUTOFF_REASONS: readonly string[] = ['wall_clock', 'step_limit']

export interface DeepResearchCutoff {
  reason: DeepCutoffReason | null
  salvaged: boolean
  sourceCount?: number
  elapsedSeconds?: number
}

export const deepResearchCutoff = (steps: readonly StatusRow[]): DeepResearchCutoff | null => {
  const detail = lastStatusDetail(steps, ['budget:deep'])
  if (detail?.truncated !== true) return null
  const reason = typeof detail.reason === 'string' ? detail.reason.trim() : ''
  return {
    reason: DEEP_CUTOFF_REASONS.includes(reason) ? (reason as DeepCutoffReason) : null,
    salvaged: detail.salvaged === true,
    sourceCount: countOf(detail.source_count),
    elapsedSeconds: countOf(detail.elapsed_seconds),
  }
}

const STORED_STEP_REASON: Readonly<Record<string, AnswerDegradedReason>> = { grundlage_unread: 'basis_unread' }

export const answerDegradations = (steps: readonly StatusRow[]): AnswerDegradedReason[] => {
  const detail = lastStatusDetail(steps, ['degraded'])
  if (detail?.degraded !== true) return []
  const out: AnswerDegradedReason[] = []
  for (const token of stringsOf(detail.reasons)) {
    const reason = (STORED_STEP_REASON[token] ?? token) as AnswerDegradedReason
    if (ANSWER_DEGRADED_REASONS.includes(reason) && !out.includes(reason)) out.push(reason)
  }
  return out
}
