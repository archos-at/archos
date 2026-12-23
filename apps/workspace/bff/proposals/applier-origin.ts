import { actingDecision, type ActingOrigin } from '@/lib/agent-api/acting-session'
import type { AuthorizedSession } from '@/lib/auth/types'

export interface OwnShelfRecord {
  readonly onBehalfOf?: string
  readonly ownShelfOf?: string | null
}

export interface AppliedProposal extends OwnShelfRecord {
  readonly session: AuthorizedSession
  readonly projectId?: string | null
  readonly proposalId?: string
  readonly byMode?: boolean
}

export function appliesOwnShelf(applied: AppliedProposal): boolean {
  const { userId } = applied.session
  return applied.projectId === null && applied.onBehalfOf === userId && applied.ownShelfOf === userId
}

export function applierOrigin(applied: AppliedProposal): ActingOrigin {
  if (!applied.proposalId) return {}
  const decisionSource = applied.byMode ? ('mode' as const) : actingDecision()?.decisionSource
  return {
    proposalId: applied.proposalId,
    ...(decisionSource ? { decisionSource } : {}),
    ...(appliesOwnShelf(applied) ? { ownShelfApplier: applied.session.userId } : {}),
  }
}
