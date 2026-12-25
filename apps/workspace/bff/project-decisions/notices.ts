import 'server-only'
import type { ProjectDecisionRow } from '@/lib/db/schema/project-decisions'
import { bestEffortInbox } from '@/lib/inbox/best-effort'
import { postponedRequests } from '@/lib/inbox/inbox-asked'
import { inboxGroupKey } from '@/lib/inbox/registry'
import { emitInboxItems, resolveInboxItemsFor, rewriteInboxPayloadsAnchoredOn } from '@/lib/inbox/service'
import { findProjectInOrg } from '@/lib/projects/repository'
import { excerptAround } from '@/lib/text/excerpt'
import type { DecisionScope } from './reach'
import { waitingDecisionsOf, type WaitingDecisions } from './waiting-repository'

export type NoticedDecision = Pick<ProjectDecisionRow, 'id' | 'organizationId' | 'projectId' | 'statement' | 'askedUserId' | 'writtenBy' | 'confirmedBy' | 'overSaidBy' | 'internal'>

const EXCERPT_LENGTH = 160
const ONE_OF_SEVERAL_LENGTH = 70
const excerptOf = ({ statement, internal }: Pick<ProjectDecisionRow, 'statement' | 'internal'>, length = EXCERPT_LENGTH): string | null =>
  internal ? null : excerptAround(statement, null, length)
const inOneLine = (parts: readonly (string | null | undefined)[]): string | null => parts.filter(Boolean).join(' · ') || null

const withNote = (decision: Pick<ProjectDecisionRow, 'statement' | 'internal'>, note: string | null | undefined): string | null =>
  decision.internal ? null : inOneLine([note && `"${note}"`, excerptOf(decision)])

const factsOf = ({ waiting, newest }: WaitingDecisions) => {
  const [only] = waiting === 1 ? newest : []
  if (only?.asksIfOver) return { waiting, variant: 'whether_over', excerpt: withNote(only, only.overNote) }
  return { waiting, variant: only ? 'one' : 'many', excerpt: inOneLine(newest.map((one) => excerptOf(one, only ? EXCERPT_LENGTH : ONE_OF_SEVERAL_LENGTH))) }
}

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
        groupKey: askedGroupKey(projectId),
        payload: { subject: project?.name ?? null, ...facts },
      },
    ])
  })

const askedGroupKey = (projectId: string) => inboxGroupKey('decision.confirm_requested', 'project', projectId, null)

/** The day each person asked in this project put their entry off to: what they said about when they answer. */
export const promisesIn = async ({ organizationId, projectId }: DecisionScope): Promise<ReadonlyMap<string, Date>> => {
  const promises = await postponedRequests(organizationId, [askedGroupKey(projectId)])
  return new Map(promises.map((one) => [one.recipientUserId, one.until]))
}

export const promisesAcross = async (organizationId: string, projectIds: readonly string[]): Promise<ReadonlyMap<string, Date>> => {
  const projectOf = new Map(projectIds.map((projectId) => [askedGroupKey(projectId), projectId]))
  const promises = await postponedRequests(organizationId, [...projectOf.keys()])
  return new Map(promises.map((one) => [`${projectOf.get(one.groupKey)}:${one.recipientUserId}`, one.until]))
}

const askAgain = (decision: NoticedDecision, recipientUserId: string | null, actorUserId: string, variant: 'reminder' | 'returned' | 'said_over', excerpt: string | null): Promise<void> =>
  bestEffortInbox(`${variant} decision ${decision.id}`, decision.organizationId, async () => {
    const { organizationId, projectId } = decision
    if (!recipientUserId) return
    const [project, { waiting }] = await Promise.all([findProjectInOrg(projectId, organizationId), waitingDecisionsOf(decision, recipientUserId)])
    await emitInboxItems([
      {
        organizationId,
        recipientUserId,
        type: 'decision.confirm_requested',
        resourceType: 'project',
        resourceId: projectId,
        anchorId: projectId,
        actorUserId,
        groupKey: askedGroupKey(projectId),
        payload: { subject: project?.name ?? null, waiting, variant, excerpt },
      },
    ])
  })

export const onReminded = (decision: NoticedDecision, actorUserId: string, note?: string): Promise<void> =>
  askAgain(decision, decision.askedUserId, actorUserId, 'reminder', inOneLine([note && `"${note}"`, excerptOf(decision)]))

export const onReturned = (decision: NoticedDecision, actorUserId: string): Promise<void> => askAgain(decision, decision.writtenBy, actorUserId, 'returned', excerptOf(decision))

export const onSaidOver = (decision: NoticedDecision, askedUserId: string, actorUserId: string, note?: string): Promise<void> =>
  askAgain(decision, askedUserId, actorUserId, 'said_over', withNote(decision, note))

export const onDecisionAnswered = (decision: NoticedDecision, outcome: 'confirmed' | 'passed_on' | 'denied' | 'outdated' | 'taken_back' | 'held_again' | 'still_holds' | 'replaces_another', actorUserId: string): Promise<void> =>
  bestEffortInbox(`answer to decision ${decision.id}`, decision.organizationId, async () => {
    const { id, organizationId, projectId, writtenBy, confirmedBy, overSaidBy } = decision
    const concerns = { outdated: [writtenBy, confirmedBy, overSaidBy], still_holds: [overSaidBy], held_again: [writtenBy, confirmedBy], replaces_another: [confirmedBy], confirmed: [writtenBy], passed_on: [writtenBy], denied: [writtenBy], taken_back: [writtenBy] }[outcome]
    const told = [...new Set(concerns)].filter((userId) => userId !== null).filter((userId) => userId !== actorUserId)
    if (told.length === 0) return
    const project = await findProjectInOrg(projectId, organizationId)
    await emitInboxItems(
      told.map((recipientUserId) => ({
        organizationId,
        recipientUserId,
        type: 'decision.answered',
        resourceType: 'project',
        resourceId: projectId,
        anchorId: id,
        actorUserId,
        groupKey: inboxGroupKey('decision.answered', 'project', projectId, id),
        payload: { subject: project?.name ?? null, excerpt: excerptOf(decision), variant: outcome },
      }))
    )
  })

export const keepAskedOf = (scope: DecisionScope, userId: string): Promise<void> =>
  bestEffortInbox(`decisions waiting for a person in ${scope.projectId}`, scope.organizationId, async () => {
    const waits = await waitingDecisionsOf(scope, userId)
    const { organizationId, projectId } = scope
    if (waits.waiting === 0) {
      await resolveInboxItemsFor([{ organizationId, recipientUserId: userId, groupKey: askedGroupKey(projectId) }])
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
