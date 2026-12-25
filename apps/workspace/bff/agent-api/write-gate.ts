import 'server-only'

import { conversationRecord } from '@/lib/conversations/restricted-use'
import { withTenant } from '@/lib/db/tenant-context'
import { PRODUCT_NAME } from '@/lib/brand'
import { READ_REFUSALS, proposalReachRefusal } from './conversation-audience'
import type { AgentOperation } from './operation'
import { type TargetInput, TooManyTargetsError, requireTargetsReadable, targetsOf } from './operation-targets'
import { admitOwnShelfWrite } from './own-shelf-write'
import type { AgentPrincipal } from './principal'

export const SHARED_WRITES: ReadonlySet<string> = new Set([
  'annotation-batch-create',
  'annotation-create',
  'annotation-update',
  'annotation-delete',
  'annotation-reply-create',
])

export const SHARED_WRITE_REFUSAL =
  'Not possible: this conversation has used content from a folder with restricted access, from another project, ' +
  'from the person’s own shelf or from one of their connectors. ' +
  'What ' + PRODUCT_NAME + ' writes there is seen by everyone who opens it, so it stays here in the chat. Tell the person ' +
  'you can answer it only here; do not retry.'

async function sharedWriteRefusal(principal: AgentPrincipal): Promise<string | null> {
  const conversationId = principal.conversationId
  if (!conversationId) return null
  const record = await conversationRecord(principal.session.organizationId, conversationId, principal.projectId ?? null)
  const confined = record.folders.length > 0 || record.otherProjects.length > 0 || record.personalShelf || record.connectors
  return confined ? SHARED_WRITE_REFUSAL : null
}

export async function directWriteRefusal(
  principal: AgentPrincipal,
  op: Pick<AgentOperation, 'name' | 'path'>,
  input: TargetInput,
): Promise<string | null> {
  let targets
  try {
    targets = targetsOf(op, input)
  } catch (error) {
    if (error instanceof TooManyTargetsError) return READ_REFUSALS.tooMany
    throw error
  }
  const { session } = principal
  return withTenant({ organizationId: session.organizationId, userId: session.userId }, async () => {
    await admitOwnShelfWrite(principal, op, input, targets)
    await requireTargetsReadable(session, targets)
    const outsideReach = await proposalReachRefusal(principal, targets)
    if (outsideReach) return outsideReach
    return SHARED_WRITES.has(op.name) ? sharedWriteRefusal(principal) : null
  })
}
