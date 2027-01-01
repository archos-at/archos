import 'server-only'
import type { InboxItemType } from '@/lib/db/schema/inbox'
import { bestEffortInbox } from '@/lib/inbox/best-effort'
import { inboxGroupKey } from '@/lib/inbox/registry'
import { emitInboxItems, resolveInboxItemsAnchoredOn, rewriteInboxPayloadsAnchoredOn } from '@/lib/inbox/service'
import { findProjectInOrg } from '@/lib/projects/repository'
import { remindedFor, type DueReminder } from '@/lib/annotations/attention'
import type { ProjectIssueRow } from '@/lib/db/schema/project-issues'
import { excerptAround } from '@/lib/text/excerpt'

export type NoticedIssue = Pick<ProjectIssueRow, 'id' | 'organizationId' | 'projectId' | 'number' | 'body' | 'dueOn'>

const EXCERPT_LENGTH = 160

export const issueGroupKey = (type: InboxItemType, issue: Pick<NoticedIssue, 'id' | 'projectId'>): string =>
  inboxGroupKey(type, 'project', issue.projectId, issue.id)

async function tell(
  type: InboxItemType,
  issue: NoticedIssue,
  recipientUserId: string,
  variant: string,
  actorUserId: string | null,
  { reminder = null, text = issue.body }: { reminder?: string | null; text?: string } = {}
): Promise<void> {
  const project = await findProjectInOrg(issue.projectId, issue.organizationId)
  await emitInboxItems([
    {
      organizationId: issue.organizationId,
      recipientUserId,
      type,
      resourceType: 'project',
      resourceId: issue.projectId,
      anchorId: issue.id,
      actorUserId,
      groupKey: issueGroupKey(type, issue),
      payload: { subject: project?.name ?? null, excerpt: excerptAround(text, null, EXCERPT_LENGTH), variant, dueOn: issue.dueOn, reminder },
    },
  ])
}

const forget = (issue: Pick<NoticedIssue, 'id' | 'organizationId'>, recipientUserId?: string) =>
  resolveInboxItemsAnchoredOn({
    organizationId: issue.organizationId,
    types: ['annotation.assigned_to_you'],
    anchorId: issue.id,
    ...(recipientUserId && { recipientUserId }),
  })

/** Who moves their own date needs no news of it, but the entry they already have must not go on naming the old one. */
const keepDueDay = (issue: NoticedIssue, recipientUserId: string) =>
  rewriteInboxPayloadsAnchoredOn({
    organizationId: issue.organizationId,
    types: ['annotation.assigned_to_you'],
    anchorId: issue.id,
    recipientUserId,
    facts: { dueOn: issue.dueOn, reminder: null, variant: 'issue' },
  })

/** New wording is no news either: the holder's entry only reads what the point says now. */
export const onIssueReworded = (issue: NoticedIssue): Promise<void> =>
  bestEffortInbox(`wording of issue ${issue.id}`, issue.organizationId, async () => {
    await rewriteInboxPayloadsAnchoredOn({
      organizationId: issue.organizationId,
      types: ['annotation.assigned_to_you'],
      anchorId: issue.id,
      facts: { excerpt: excerptAround(issue.body, null, EXCERPT_LENGTH) },
    })
  })

export async function onIssueHeld(
  issue: NoticedIssue,
  { assigneeUserId, previous, actorUserId, byAgent }: { assigneeUserId: string | null; previous: string | null; actorUserId: string; byAgent: boolean }
): Promise<void> {
  await bestEffortInbox(`assignee of issue ${issue.id}`, issue.organizationId, async () => {
    if (previous && previous !== assigneeUserId) await forget(issue, previous)
    if (!assigneeUserId) return
    const redated = previous === assigneeUserId
    if (assigneeUserId === actorUserId) {
      if (redated) await keepDueDay(issue, assigneeUserId)
      return
    }
    const variant = `issue${redated ? '_redated' : ''}${byAgent ? '_agent' : ''}`
    await tell('annotation.assigned_to_you', issue, assigneeUserId, variant, actorUserId)
  })
}

export async function onIssueClosed(issue: NoticedIssue & { createdBy: string }, as: 'resolved' | 'dismissed', actorUserId: string): Promise<void> {
  await bestEffortInbox(`closing issue ${issue.id}`, issue.organizationId, async () => {
    await forget(issue)
    if (issue.createdBy !== actorUserId) await tell('annotation.activity', issue, issue.createdBy, `issue_${as}`, actorUserId)
  })
}

export async function onIssueReplied(
  issue: NoticedIssue,
  { text, recipients, actorUserId, byAgent }: { text: string; recipients: readonly string[]; actorUserId: string; byAgent: boolean }
): Promise<void> {
  await bestEffortInbox(`reply on issue ${issue.id}`, issue.organizationId, async () => {
    for (const recipient of recipients) {
      await tell('annotation.activity', issue, recipient, byAgent ? 'issue_reply_agent' : 'issue_reply', actorUserId, { text })
    }
  })
}

export const onIssueDue = (issue: NoticedIssue & { dueOn: string; assigneeUserId: string }, reminder: DueReminder): Promise<void> =>
  tell('annotation.assigned_to_you', issue, issue.assigneeUserId, `issue_${reminder}`, null, { reminder: remindedFor(reminder, issue.dueOn) })
