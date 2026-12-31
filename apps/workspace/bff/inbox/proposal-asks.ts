import 'server-only'

import { findOperation } from '@/lib/agent-api/catalog'
import { describeTargets, type PersonNames } from '@/lib/agent-api/operation-targets'
import type { AuthorizedSession } from '@/lib/auth/types'
import { parseKindPayload } from '@/lib/proposals/kinds'
import { findOpenProposalsAskedOf, type ProposedChangeRow } from '@/lib/proposals/repository'
import { loadOrganizationDirectory } from '@/lib/sharing/directory'
import { inPool } from '@/lib/utils/in-pool'
import { proposalAskOf, type NamedTarget } from './proposal-ask'
import type { InboxProposalAsk } from './types'

const READ_AT_ONCE = 5
/** One more than a line names, so it can say that there are more. */
const TARGETS_NAMED = 4

async function askOf(session: AuthorizedSession, row: ProposedChangeRow, people: PersonNames): Promise<InboxProposalAsk | null> {
  try {
    const typed = parseKindPayload(row.kind, row.payload)
    const op = typed.kind === 'operation' ? findOperation(typed.payload.operation) : undefined
    const targets: NamedTarget[] = op && typed.kind === 'operation' ? await describeTargets(session, op, typed.payload.input, people, TARGETS_NAMED) : []
    return proposalAskOf({ projectId: row.projectId, ...typed }, targets)
  } catch (error) {
    console.warn(`[inbox] proposal ${row.id} could not be described:`, error)
    return null
  }
}

/** What each of these open proposals of the reader asks, in names the reader may see today. */
export async function readProposalAsks(session: AuthorizedSession, proposalIds: readonly string[]): Promise<Map<string, InboxProposalAsk | null>> {
  const [rows, people] = await Promise.all([
    findOpenProposalsAskedOf(session.organizationId, session.userId, proposalIds),
    loadOrganizationDirectory(session.organizationId),
  ])
  return new Map(await inPool(rows, READ_AT_ONCE, async (row) => [row.id, await askOf(session, row, people)] as const))
}
