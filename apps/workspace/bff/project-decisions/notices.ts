import 'server-only'
import type { ProjectDecisionRow } from '@/lib/db/schema/project-decisions'
import { bestEffortInbox } from '@/lib/inbox/best-effort'
import { inboxGroupKey } from '@/lib/inbox/registry'
import { emitInboxItems, resolveInboxItemsFor, rewriteInboxPayloadsAnchoredOn } from '@/lib/inbox/service'
import { findProjectInOrg } from '@/lib/projects/repository'
import { excerptAround } from '@/lib/text/excerpt'
import { waitingDecisionsOf, type DecisionScope, type WaitingDecisions } from './repository'

export type NoticedDecision = Pick<ProjectDecisionRow, 'id' | 'organizationId' | 'projectId' | 'statement' | 'askedUserId' | 'createdBy' | 'internal'>

const EXCERPT_LENGTH = 160
const excerptOf = ({ statement, internal }: Pick<ProjectDecisionRow, 'statement' | 'internal'>): string | null =>
  internal ? null : excerptAround(statement, null, EXCERPT_LENGTH)

/** One waiting decision is shown by its sentence, several by their number: the newest alone would hide the rest. */
const factsOf = ({ waiting, newest }: WaitingDecisions) => ({
  waiting,
  variant: waiting === 1 ? 'one' : 'many',
  excerpt: waiting === 1 && newest ? excerptOf(newest) : null,
})

/** One entry per project however many decisions wait there: whoever has nine to confirm opens one list. */
export const onConfirmationAsked = (decision: NoticedDecision, actorUserId: string): Promise<void> =>
  bestEffortInbox(`confirming decision ${decision.id}`, decision.organizationId, async () => {
    const { organizationId, projectId, askedUserId } = decision
    if (!askedUserId || askedUserId === actorUserId) return
    const [project, waits] = await Promise.all([findProjectInOrg(projectId, organizationId), waitingDecisionsOf(decision, askedUserId)])
    const facts = factsOf(waits)
    await emitInboxItems([
      {
        organizationId,
        recipientUserId: askedUserId,
        type: 'decision.confirm_requested',
        resourceType: 'project',
        resourceId: projectId,
        anchorId: projectId,
        actorUserId: facts.variant === 'one' ? actorUserId : null,
        groupKey: inboxGroupKey('decision.confirm_requested', 'project', projectId, null),
        payload: { subject: project?.name ?? null, ...facts },
      },
    ])
  })

export const onDecisionAnswered = (decision: NoticedDecision, outcome: 'confirmed' | 'passed_on' | 'denied', actorUserId: string): Promise<void> =>
  bestEffortInbox(`answer to decision ${decision.id}`, decision.organizationId, async () => {
    const { id, organizationId, projectId, createdBy } = decision
    if (createdBy === actorUserId) return
    const project = await findProjectInOrg(projectId, organizationId)
    await emitInboxItems([
      {
        organizationId,
        recipientUserId: createdBy,
        type: 'decision.answered',
        resourceType: 'project',
        resourceId: projectId,
        anchorId: id,
        actorUserId,
        groupKey: inboxGroupKey('decision.answered', 'project', projectId, id),
        payload: { subject: project?.name ?? null, excerpt: excerptOf(decision), variant: outcome },
      },
    ])
  })

/** Brings the entry of the person asked in line with what still waits for them, without calling them again. */
export const keepAskedOf = (scope: DecisionScope, userId: string): Promise<void> =>
  bestEffortInbox(`decisions waiting for a person in ${scope.projectId}`, scope.organizationId, async () => {
    const waits = await waitingDecisionsOf(scope, userId)
    const { organizationId, projectId } = scope
    if (waits.waiting === 0) {
      const groupKey = inboxGroupKey('decision.confirm_requested', 'project', projectId, null)
      await resolveInboxItemsFor([{ organizationId, recipientUserId: userId, groupKey }])
      return
    }
    await rewriteInboxPayloadsAnchoredOn({
      organizationId,
      types: ['decision.confirm_requested'],
      anchorId: projectId,
      recipientUserId: userId,
      facts: factsOf(waits),
    })
  })
