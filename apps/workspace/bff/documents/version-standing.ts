import type {
  DocumentReviewOutcome,
  DocumentVersionStanding,
  DocumentVersionState,
} from './lifecycle-vocabulary'

/** The latest review round of a version, as standing needs it. */
export interface StandingRound {
  readonly outcome: DocumentReviewOutcome
  readonly decidedContentHash: string | null
}

export interface StandingVersion {
  readonly state: DocumentVersionState
  readonly contentHash: string | null
}

/**
 * Where a version stands: the one place that reads a stored state and its
 * latest review round together (ADR-0219). Rows an older build wrote
 * (`in_review`, `changes_requested`, `rejected`) stand where their names say,
 * so both encodings read the same on every path.
 */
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

/** Where the transition table reads a stored version from: `(from, round)`. */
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

/** The same position read off a standing, for a client that holds only the wire. */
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

/** A draft is stale when the current version is not the one it was forked from. */
export function draftIsStale(
  version: { readonly baseVersionId: string | null },
  currentVersionId: string | null,
): boolean {
  if (currentVersionId === null) return false
  return version.baseVersionId !== currentVersionId
}
