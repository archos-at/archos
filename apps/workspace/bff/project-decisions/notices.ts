import 'server-only'
import type { ProjectDecisionRow } from '@/lib/db/schema/project-decisions'
import type { InboxItemType } from '@/lib/db/schema/inbox'
import { bestEffortInbox } from '@/lib/inbox/best-effort'
import { inboxGroupKey } from '@/lib/inbox/registry'
import { emitInboxItems, resolveInboxItemsFor } from '@/lib/inbox/service'
import { findProjectInOrg } from '@/lib/projects/repository'
import { excerptAround } from '@/lib/text/excerpt'
import { countWaitingFor } from './repository'

export type NoticedDecision = Pick<ProjectDecisionRow, 'id' | 'organizationId' | 'projectId' | 'statement' | 'askedUserId' | 'createdBy'>

const EXCERPT_LENGTH = 160

async function tell(type: InboxItemType, decision: NoticedDecision, recipientUserId: string, actorUserId: string, anchorId: string | null, variant: string | null) {
  const project = await findProjectInOrg(decision.projectId, decision.organizationId)
  await emitInboxItems([
    {
      organizationId: decision.organizationId,
      recipientUserId,
      type,
      resourceType: 'project',
      resourceId: decision.projectId,
      anchorId,
      actorUserId,
      groupKey: inboxGroupKey(type, 'project', decision.projectId, anchorId),
      payload: { subject: project?.name ?? null, excerpt: excerptAround(decision.statement, null, EXCERPT_LENGTH), variant },
    },
  ])
}

/** One entry per project however many decisions wait there: whoever has nine to confirm opens one list. */
export const onConfirmationAsked = (decision: NoticedDecision, actorUserId: string): Promise<void> =>
  bestEffortInbox(`confirming decision ${decision.id}`, decision.organizationId, async () => {
    if (decision.askedUserId && decision.askedUserId !== actorUserId) {
      await tell('decision.confirm_requested', decision, decision.askedUserId, actorUserId, null, null)
    }
  })

export const onDecisionAnswered = (decision: NoticedDecision, outcome: 'confirmed' | 'passed_on' | 'denied', actorUserId: string): Promise<void> =>
  bestEffortInbox(`answer to decision ${decision.id}`, decision.organizationId, async () => {
    if (decision.createdBy !== actorUserId) await tell('decision.answered', decision, decision.createdBy, actorUserId, decision.id, outcome)
  })

export const settleAskedOf = (scope: { organizationId: string; projectId: string }, userId: string): Promise<void> =>
  bestEffortInbox(`decisions waiting for a person in ${scope.projectId}`, scope.organizationId, async () => {
    if ((await countWaitingFor(scope, userId)) > 0) return
    const groupKey = inboxGroupKey('decision.confirm_requested', 'project', scope.projectId, null)
    await resolveInboxItemsFor([{ organizationId: scope.organizationId, recipientUserId: userId, groupKey }])
  })
