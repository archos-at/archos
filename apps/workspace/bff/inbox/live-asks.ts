import 'server-only'

import { findOperation } from '@/lib/agent-api/catalog'
import { describeTargets, type PersonNames } from '@/lib/agent-api/operation-targets'
import type { AuthorizedSession } from '@/lib/auth/types'
import { parseKindPayload } from '@/lib/proposals/kinds'
import { findOpenProposalsAskedOf, type ProposedChangeRow } from '@/lib/proposals/repository'
import { loadOrganizationDirectory } from '@/lib/sharing/directory'
import { inPool } from '@/lib/utils/in-pool'
import { matterKeyOfChange } from './inbox-matter'
import { proposalAskOf, type NamedTarget } from './proposal-ask'
import type { InboxItemView, InboxProposalAsk } from './types'

const READ_AT_ONCE = 5
const MOST_TARGETS_READ = 4

async function askOf(session: AuthorizedSession, row: ProposedChangeRow, people: PersonNames): Promise<InboxProposalAsk | null> {
  try {
    const typed = parseKindPayload(row.kind, row.payload)
    const op = typed.kind === 'operation' ? findOperation(typed.payload.operation) : undefined
    const targets: NamedTarget[] = op && typed.kind === 'operation' ? await describeTargets(session, op, typed.payload.input, people, MOST_TARGETS_READ) : []
    return proposalAskOf({ projectId: row.projectId, ...typed }, targets)
  } catch (error) {
    console.warn(`[inbox] proposal ${row.id} could not be described:`, error)
    return null
  }
}

const asksForChange = (view: InboxItemView): view is InboxItemView & { anchorId: string } =>
  view.type === 'agent.proposal_waiting' && view.anchorId !== null && view.href !== null

/** A caller of its own: whoever only tells somebody something would otherwise load every operation there is. */
export async function withProposalAsks(session: AuthorizedSession, views: readonly InboxItemView[]): Promise<InboxItemView[]> {
  const waiting = views.filter(asksForChange)
  if (waiting.length === 0) return [...views]
  const [rows, people] = await Promise.all([
    findOpenProposalsAskedOf(session.organizationId, session.userId, waiting.map((view) => view.anchorId)),
    loadOrganizationDirectory(session.organizationId),
  ])
  const asks = new Map(await inPool(rows, READ_AT_ONCE, async (row) => [row.id, await askOf(session, row, people)] as const))
  return views.map((view) => {
    const proposal = asksForChange(view) ? asks.get(view.anchorId) : null
    return proposal ? { ...view, proposal, matterKey: matterKeyOfChange(proposal.sameAs) } : view
  })
}
