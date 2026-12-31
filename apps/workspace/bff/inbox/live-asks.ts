import 'server-only'

import type { AuthorizedSession } from '@/lib/auth/types'
import { matterKeyOfChange } from './inbox-matter'
import type { InboxItemView } from './types'

const asksForChange = (view: InboxItemView): view is InboxItemView & { anchorId: string } =>
  view.type === 'agent.proposal_waiting' && view.anchorId !== null && view.href !== null

/** Read when the list is, so a proposal made before says what it asks too. */
export async function withProposalAsks(session: AuthorizedSession, views: readonly InboxItemView[]): Promise<InboxItemView[]> {
  const waiting = views.filter(asksForChange)
  if (waiting.length === 0) return [...views]
  // Loaded here because the operations a proposal names include the inbox's own.
  const { readProposalAsks } = await import('./proposal-asks')
  const asks = await readProposalAsks(session, waiting.map((view) => view.anchorId))
  return views.map((view) => {
    const proposal = asksForChange(view) ? asks.get(view.anchorId) : null
    return proposal ? { ...view, proposal, matterKey: matterKeyOfChange(proposal.sameAs) } : view
  })
}
