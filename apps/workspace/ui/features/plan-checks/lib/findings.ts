import type { Translator } from '@/i18n/translate'
import {
  FINDING_GROUPS,
  isNotReachedReason,
  type CheckPointView,
  type FindingGroup,
  type FindingView,
  type PlanCheckView,
} from '@/lib/plan-checks/wire'
import { PlanCheckRequestError } from '@/lib/plan-checks/client'

/** The groups the view lists open; "complies" folds away because it asks nothing of the reader. */
export const FOLDED_GROUPS: readonly FindingGroup[] = ['met']

export interface FindingSection {
  group: FindingGroup
  findings: FindingView[]
  folded: boolean
}

export function findingSections(findings: readonly FindingView[]): FindingSection[] {
  return FINDING_GROUPS.map((group) => ({
    group,
    findings: findings.filter((finding) => finding.group === group && !finding.setAside),
    folded: FOLDED_GROUPS.includes(group),
  })).filter((section) => section.findings.length > 0)
}

export const setAsideFindings = (findings: readonly FindingView[]): FindingView[] => findings.filter((finding) => finding.setAside)

/** What was not checked, and why: the points the run could not check or decide, then those it never reached. */
export function notCheckedPoints(points: readonly CheckPointView[]): CheckPointView[] {
  return points.filter((point) => point.outcome === 'not_checked' || point.outcome === 'undecidable')
}

export function reasonText(reason: string | null, t: Translator): string | null {
  if (!reason) return null
  if (isNotReachedReason(reason)) return t(reason === 'run_stopped' ? 'run.stoppedReason' : 'run.endedReason')
  return reason
}

export const documentNameOf = (check: Pick<PlanCheckView, 'documents'>, documentId: string): string =>
  check.documents.find((document) => document.documentId === documentId)?.name ?? ''

/** A refusal in the reader's words: the server sends a status and a reason code, never a sentence. */
export function errorKeyOf(error: unknown): string {
  if (!(error instanceof PlanCheckRequestError)) return 'errors.generic'
  if (error.reason === 'plan-check-budget' || error.status === 429) return 'errors.budget'
  if (error.reason === 'plan-check-no-points') return 'errors.noPoints'
  if (error.reason === 'plan-check-no-version') return 'errors.noVersion'
  if (error.status === 409) return 'errors.conflict'
  if (error.status === 503) return 'errors.start'
  return 'errors.generic'
}

export const isActive = (check: Pick<PlanCheckView, 'status'>): boolean => check.status === 'running'
