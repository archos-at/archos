import type { DocumentVersionTransition } from './lifecycle-transitions'
import type {
  DocumentReviewOutcome,
  DocumentVersionStanding,
  DocumentVersionState,
} from './lifecycle-vocabulary'

export interface StandingRound {
  readonly outcome: DocumentReviewOutcome
  readonly decidedContentHash: string | null
}

export interface StandingVersion {
  readonly state: DocumentVersionState
  readonly contentHash: string | null
}

export function versionStanding(version: StandingVersion, latestRound: StandingRound | null): DocumentVersionStanding {
  switch (version.state) {
    case 'published':
    case 'superseded':
    case 'in_review':
    case 'changes_requested':
    case 'rejected':
      return version.state
    case 'discarded':
      return latestRound?.outcome === 'rejected' ? 'rejected' : 'discarded'
    case 'draft':
      if (latestRound?.outcome === 'requested') return 'in_review'
      if (
        latestRound?.outcome === 'changes_requested' &&
        latestRound.decidedContentHash !== null &&
        latestRound.decidedContentHash === version.contentHash
      ) {
        return 'changes_requested'
      }
      return 'draft'
  }
}

export type VersionPosition = 'draft' | 'published' | 'superseded' | 'discarded'

export function transitionPosition(
  state: DocumentVersionState,
  roundOpen: boolean,
): { from: VersionPosition; round: 'open' | 'none' } {
  switch (state) {
    case 'draft':
    case 'in_review':
    case 'changes_requested':
      return { from: 'draft', round: roundOpen || state === 'in_review' ? 'open' : 'none' }
    case 'rejected':
    case 'discarded':
      return { from: 'discarded', round: 'none' }
    case 'published':
    case 'superseded':
      return { from: state, round: 'none' }
  }
}

export function standingPosition(standing: DocumentVersionStanding): { from: VersionPosition; round: 'open' | 'none' } {
  switch (standing) {
    case 'draft':
    case 'changes_requested':
      return { from: 'draft', round: 'none' }
    case 'in_review':
      return { from: 'draft', round: 'open' }
    case 'rejected':
    case 'discarded':
      return { from: 'discarded', round: 'none' }
    case 'published':
    case 'superseded':
      return { from: standing, round: 'none' }
  }
}

export function draftIsStale(
  version: { readonly baseVersionId: string | null },
  currentVersionId: string | null,
): boolean {
  if (currentVersionId === null) return false
  return version.baseVersionId !== currentVersionId
}

export function standingAfter(transition: Pick<DocumentVersionTransition, 'to' | 'roundWrite'>): DocumentVersionStanding {
  switch (transition.roundWrite) {
    case 'open':
      return 'in_review'
    case 'changes_requested':
    case 'rejected':
      return transition.roundWrite
    default:
      return transition.to
  }
}

export interface RefusalRound extends StandingRound {
  readonly comment: string | null
  readonly decidedBy: string | null
  readonly decidedAt: Date | null
}

export interface RefusalVersion extends StandingVersion {
  readonly reviewComment: string | null
  readonly reviewedBy: string | null
  readonly reviewedAt: Date | null
}

export interface ShownRefusal {
  readonly state: 'changes_requested' | 'rejected'
  readonly comment: string
  readonly decidedBy: string | null
  readonly decidedAt: Date | null
}

export function refusalShown(version: RefusalVersion, latestRound: RefusalRound | null): ShownRefusal | null {
  const standing = versionStanding(version, latestRound)
  if (standing !== 'changes_requested' && standing !== 'rejected') return null
  const decided = latestRound && latestRound.outcome === standing
    ? { comment: latestRound.comment, decidedBy: latestRound.decidedBy, decidedAt: latestRound.decidedAt }
    : { comment: version.reviewComment, decidedBy: version.reviewedBy, decidedAt: version.reviewedAt }
  if (!decided.comment?.trim()) return null
  return { state: standing, ...decided, comment: decided.comment }
}
