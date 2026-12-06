import 'server-only'

import type { AuthorizedSession } from '@/lib/auth/types'
import { isCollaborationEnabled } from '@/lib/authz/feature-flags'
import { PRODUCT_NAME } from '@/lib/brand'
import { mayOpenDocument, type OpenableDocument } from '@/lib/documents/may-open'
import { findReview } from '@/lib/drawing-reviews/repository'
import { isGuestId } from '@/lib/drawing-reviews/wire'
import { isAgentMentionId } from '@/lib/mentions/types'
import { loadOrganizationDirectory } from '@/lib/sharing/directory'
import { reconcileMentions } from '@/lib/mentions/mention-text'
import { SHARED_WITH_ALL, type MarkMention } from './types'

export function standingMentions(text: string, mentions: readonly MarkMention[]): MarkMention[] {
  const seen = new Set<string>()
  return reconcileMentions(text, mentions).filter((mention) => {
    if (seen.has(mention.targetId)) return false
    seen.add(mention.targetId)
    return true
  })
}

export async function keepMentions(
  session: AuthorizedSession,
  doc: OpenableDocument & { id: string },
  text: string,
  submitted: readonly MarkMention[],
  { agent, sharedWith = [] }: { agent: boolean; sharedWith?: readonly string[] }
): Promise<MarkMention[]> {
  const standing = standingMentions(text, submitted)
  const isAgent = (mention: MarkMention) => isAgentMentionId(mention.targetId)
  const keptAgent = (mention: MarkMention) => agent && mention.display === PRODUCT_NAME
  const guests = await guestsShownTo(session, doc, standing, sharedWith)
  const people = isCollaborationEnabled(session) ? standing.filter((mention) => !isAgent(mention) && !isGuestId(mention.targetId)) : []
  if (people.length === 0) return standing.filter((mention) => (isAgent(mention) && keptAgent(mention)) || guests.has(mention))
  const directory = await loadOrganizationDirectory(session.organizationId)
  const named = people.filter((mention) => directory.get(mention.targetId)?.name === mention.display)
  const mayOpen = await mayOpenDocument(
    session,
    doc,
    named.map((mention) => mention.targetId)
  )
  return standing.filter((mention) =>
    isAgent(mention) ? keptAgent(mention) : guests.has(mention) || (named.includes(mention) && mayOpen.has(mention.targetId))
  )
}

async function guestsShownTo(
  session: AuthorizedSession,
  doc: { id: string },
  standing: readonly MarkMention[],
  sharedWith: readonly string[]
): Promise<ReadonlySet<MarkMention>> {
  const shown = standing.filter(
    (mention) => isGuestId(mention.targetId) && (sharedWith.includes(SHARED_WITH_ALL) || sharedWith.includes(mention.targetId))
  )
  if (shown.length === 0) return new Set()
  const review = await findReview(session.organizationId, doc.id)
  const names = new Map((review && !review.closedAt ? review.people : []).filter((person) => person.external).map((person) => [person.personId, person.name]))
  return new Set(shown.filter((mention) => names.get(mention.targetId) === mention.display))
}

export function newlyMentioned(
  after: readonly MarkMention[],
  before: readonly MarkMention[],
  writerUserId: string
): string[] {
  const already = new Set(before.map((mention) => mention.targetId))
  return [
    ...new Set(
      after
        .map((mention) => mention.targetId)
        .filter((targetId) => !isAgentMentionId(targetId) && !isGuestId(targetId) && targetId !== writerUserId && !already.has(targetId))
    ),
  ]
}

export const mentionsAgent = (mentions: readonly MarkMention[]): boolean =>
  mentions.some((mention) => isAgentMentionId(mention.targetId))

export function noLongerMentioned(
  before: readonly MarkMention[],
  remaining: ReadonlyArray<readonly MarkMention[]>
): string[] {
  const still = new Set(remaining.flat().map((mention) => mention.targetId))
  return [
    ...new Set(
      before
        .map((mention) => mention.targetId)
        .filter((targetId) => !isAgentMentionId(targetId) && !isGuestId(targetId) && !still.has(targetId))
    ),
  ]
}
