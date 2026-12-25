import { checksCitationsOnly, type ConfidenceCheck, type ConfidenceFinding } from '@/lib/conversations/confidence-check'
import type { Translator } from '@/i18n'
import { NO_FAILED_STEPS, failedWords, type FailedSteps } from './failed-steps'
import { heldAgainstASource } from './finding-source'

export const JOIN = '\u00A0· '

export type HeaderStatus =
  | 'live'
  | 'waiting'
  | 'recovering'
  | 'interrupted'
  | 'stopped'
  | 'failed'
  | 'handedOff'
  | 'refused'
  | 'askedBack'
  | 'flagged'
  | 'done'

export type ThinkingEnding = 'failed' | 'handed_off' | 'refused'

export interface HeaderStatusInput {
  isThinking: boolean
  isWaiting: boolean
  isInterrupted: boolean
  isRecoveryPending: boolean
  isStopped: boolean
  endedAs?: ThinkingEnding
  asksBack: boolean
  worst: WorstFinding | null
  nothingWorked?: boolean
  someFailed?: boolean
}

const ENDINGS: Record<ThinkingEnding, HeaderStatus> = {
  failed: 'failed',
  handed_off: 'handedOff',
  refused: 'refused',
}

export function headerStatus(input: HeaderStatusInput): HeaderStatus {
  if (input.isThinking) return 'live'
  if (input.isWaiting) return 'waiting'
  if (input.isInterrupted) return input.isRecoveryPending ? 'recovering' : 'interrupted'
  if (input.isStopped) return 'stopped'
  if (input.endedAs) return ENDINGS[input.endedAs]
  if (input.worst?.sinks || input.nothingWorked) return 'flagged'
  if (input.asksBack) return 'askedBack'
  return input.someFailed ? 'flagged' : 'done'
}

export const isSettledAnswer = (status: HeaderStatus): boolean =>
  status === 'done' || status === 'flagged' || status === 'askedBack'

export interface WorstFinding {
  problem: 'contradicted'
  findings: readonly ConfidenceFinding[]
  sinks: true
}

export function worstFinding(check: ConfidenceCheck | undefined): WorstFinding | null {
  if (check?.status !== 'judged' || !checksCitationsOnly(check)) return null
  const findings = check.findings.filter((finding) => finding.problem === 'contradicted' && heldAgainstASource(finding))
  return findings.length > 0 ? { problem: 'contradicted', findings, sinks: true } : null
}

export interface HeaderWarning {
  kind: WorstFinding['problem'] | 'failed' | 'files' | 'open'
  count: number
  failed?: FailedSteps
}

export const SHORT_WARNING: Record<Exclude<HeaderWarning['kind'], 'failed'>, string> = {
  open: 'thinking.work.gistMisses',
  files: 'thinking.derivationWarning.files',
  contradicted: 'thinking.derivationWarning.contradicted',
}

export interface WordedWarning extends HeaderWarning {
  text: string
  short: string
}

export function wordedWarning(t: Translator, pill: HeaderWarning): WordedWarning {
  if (pill.kind === 'failed') {
    const { full, short } = failedWords(t, pill.failed ?? NO_FAILED_STEPS)
    return { ...pill, text: full, short }
  }
  return { ...pill, text: t(`thinking.derivationWarning.${pill.kind}`, { count: pill.count }), short: t(SHORT_WARNING[pill.kind], { count: pill.count }) }
}

export function headerWarning(
  status: HeaderStatus,
  worst: WorstFinding | null,
  calls: { failedBy: FailedSteps; open: number; files?: number },
  besideModelChange = false
): HeaderWarning | null {
  if (!isSettledAnswer(status)) return null
  if (worst) return { kind: worst.problem, count: worst.findings.length }
  if (calls.files) return { kind: 'files', count: calls.files }
  if (besideModelChange) return null
  if (calls.failedBy.length > 0) return { kind: 'failed', count: calls.failedBy.length, failed: calls.failedBy }
  if (calls.open > 0) return { kind: 'open', count: calls.open }
  return null
}

const TRAILING_MARKS = /[*_"'“”„»«)\]\s]+$/

const MARKER = /\[\d+\]/

export function answerAsksBack(text: string | undefined, cited: number): boolean {
  if (!text || cited > 0 || MARKER.test(text)) return false
  const last = text.trim().split('\n').at(-1) ?? ''
  return last.replace(TRAILING_MARKS, '').endsWith('?')
}
