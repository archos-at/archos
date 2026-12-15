import 'server-only'
import { ConflictError, ForbiddenError, UnprocessableError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { requireProjectAccess } from '@/lib/authz/projects'
import type { DocumentVersion, DocumentVersionReview } from '@/lib/db/schema/document-versions'
import type { Document } from '@/lib/db/schema/documents'
import type { DocumentVersionTransition } from './lifecycle-types'
import { listReviewCandidates, resolveReviewers } from './reviewers'
import type { ReviewRoundWrite } from './version-repository'
import type { TransitionInput } from './version-effects'

export async function requireTransitionPermission(
  session: AuthorizedSession,
  document: Document,
  transition: DocumentVersionTransition,
): Promise<void> {
  if (!document.projectId) return
  await requireProjectAccess(session, document.projectId, transition.permission)
  if (transition.alsoRequires) {
    await requireProjectAccess(session, document.projectId, transition.alsoRequires)
  }
}

type OwnWorkVersion = Pick<DocumentVersion, 'createdByActor' | 'createdInConversationId'>
type OwnWorkRound = Pick<DocumentVersionReview, 'requestedByActor' | 'requestedInConversationId'>

/** The agent's own work: a version it made in this chat, or a round it opened in this chat. */
export function isAgentOwnWork(
  version: OwnWorkVersion,
  openRound: OwnWorkRound | null,
  conversationId: string | null | undefined,
): boolean {
  if (!conversationId) return false
  if (version.createdByActor === 'agent' && version.createdInConversationId === conversationId) return true
  return openRound?.requestedByActor === 'agent' && openRound.requestedInConversationId === conversationId
}

export function assertActor(
  version: OwnWorkVersion,
  openRound: OwnWorkRound | null,
  transition: DocumentVersionTransition,
  input: TransitionInput,
): void {
  if (input.actingHuman !== false || transition.actor === 'either') return
  if (transition.actor === 'agent_own' && isAgentOwnWork(version, openRound, input.conversationId)) return
  throw new ForbiddenError(
    transition.actor === 'human'
      ? `${transition.op} is a person's decision`
      : `The agent may ${transition.op} only a version it made, or a review it opened, in this chat`,
    { op: transition.op },
  )
}

export function assertGuards(
  version: DocumentVersion,
  openRound: DocumentVersionReview | null,
  transition: DocumentVersionTransition,
  input: TransitionInput,
): void {
  assertActor(version, openRound, transition, input)
  if (transition.requires.comment && !input.comment?.trim()) {
    throw new UnprocessableError('This decision needs a comment', { op: transition.op })
  }
  if (!transition.requires.ifMatch || version.contentHash === null) return
  if (input.ifMatch == null) {
    if (input.actingHuman === false) {
      throw new UnprocessableError('An agent write names the bytes it read: send ifMatch', {
        op: transition.op,
        reason: 'if-match-required',
      })
    }
    return
  }
  if (input.ifMatch !== version.contentHash) {
    throw new ConflictError('The version changed since you read it', {
      op: transition.op,
      contentHash: version.contentHash,
    })
  }
}

/** Who asked for the open review: the round, or the stamps an older build wrote on the version. */
function requesterOf(
  version: DocumentVersion,
  openRound: DocumentVersionReview | null,
): { userId: string | null; actor: 'human' | 'agent' } {
  if (openRound) return { userId: openRound.requestedBy, actor: openRound.requestedByActor }
  return { userId: version.submittedBy, actor: version.submittedByActor }
}

export async function assertReviewGuards(
  session: AuthorizedSession,
  document: Document,
  version: DocumentVersion,
  openRound: DocumentVersionReview | null,
  transition: DocumentVersionTransition,
  input: TransitionInput,
): Promise<{ reviewers?: readonly string[]; selfReview: boolean }> {
  const requester = requesterOf(version, openRound)
  if (transition.requires.notSubmitter && requester.userId === session.userId && requester.actor === 'human') {
    const candidates = await listReviewCandidates(session, document)
    if (candidates.length > 0) {
      throw new ForbiddenError('The submitter cannot approve their own version', {
        op: transition.op,
      })
    }
    return { selfReview: true }
  }

  if (!transition.requires.reviewer) return { selfReview: false }
  const resolved = await resolveReviewers(session, document, input.reviewerUserIds)
  return { reviewers: resolved.reviewers, selfReview: resolved.selfReview }
}

export function stampFor(
  transition: Pick<DocumentVersionTransition, 'to' | 'op'>,
  session: AuthorizedSession,
  input: TransitionInput,
  now: Date,
): Record<string, unknown> {
  const comment = input.comment?.trim() || null
  const state = transition.to
  const reviewed = { reviewedBy: session.userId, reviewedAt: now, reviewComment: comment }
  switch (transition.op) {
    case 'approve':
      return {
        state,
        ...reviewed,
        approvedBy: session.userId,
        approvedAt: now,
        publishedBy: session.userId,
        publishedAt: now,
      }
    case 'submit':
      return {
        state,
        submittedBy: session.userId,
        submittedByActor: input.actingHuman === false ? ('agent' as const) : ('human' as const),
        submittedAt: now,
      }
    case 'request_changes':
    case 'reject':
      return { state, ...reviewed }
    case 'file':
      return { state, origin: 'filing', publishedBy: session.userId, publishedAt: now }
    case 'update':
    case 'replace_file':
      return { state, reviewComment: null, reviewedBy: null, reviewedAt: null, titleBlockCode: null, titleBlockIssuedOn: null }
    default:
      return { state }
  }
}

export function reviewRoundFor(
  transition: Pick<DocumentVersionTransition, 'roundWrite'>,
  session: AuthorizedSession,
  input: TransitionInput,
): ReviewRoundWrite | undefined {
  const write = transition.roundWrite
  if (!write) return undefined
  if (write === 'open') {
    const byAgent = input.actingHuman === false
    return {
      kind: 'open',
      requestedBy: session.userId,
      requestedByActor: byAgent ? 'agent' : 'human',
      requestedInConversationId: byAgent ? (input.conversationId ?? null) : null,
      reviewerUserIds: input.reviewerUserIds ?? [],
    }
  }
  return { kind: 'decide', outcome: write, decidedBy: session.userId, comment: input.comment?.trim() || null }
}
