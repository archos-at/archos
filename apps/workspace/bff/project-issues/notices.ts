import 'server-only'
import type { InboxItemType } from '@/lib/db/schema/inbox'
import { bestEffortInbox } from '@/lib/inbox/best-effort'
import { inboxGroupKey } from '@/lib/inbox/registry'
import { emitInboxItems, resolveInboxItemsAnchoredOn } from '@/lib/inbox/service'
import { findProjectInOrg } from '@/lib/projects/repository'
import { remindedFor, type DueReminder } from '@/lib/annotations/attention'
import type { ProjectIssueRow } from '@/lib/db/schema/project-issues'

export type NoticedIssue = Pick<ProjectIssueRow, 'id' | 'organizationId' | 'projectId' | 'number' | 'body' | 'dueOn'>

const EXCERPT_LENGTH = 160

const excerptOf = (text: string): string => {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length > EXCERPT_LENGTH ? `${line.slice(0, EXCERPT_LENGTH - 1)}…` : line
}

export const issueGroupKey = (type: InboxItemType, issue: Pick<NoticedIssue, 'id' | 'projectId'>): string =>
  inboxGroupKey(type, 'project', issue.projectId, issue.id)

async function tell(
  type: InboxItemType,
  issue: NoticedIssue,
  recipientUserId: string,
  variant: string,
  actorUserId: string | null,
  reminder: string | null = null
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
      payload: { subject: project?.name ?? null, excerpt: excerptOf(issue.body), variant, dueOn: issue.dueOn, reminder },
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

export async function onIssueHeld(
  issue: NoticedIssue,
  { assigneeUserId, previous, actorUserId, byAgent }: { assigneeUserId: string | null; previous: string | null; actorUserId: string; byAgent: boolean }
): Promise<void> {
  await bestEffortInbox(`assignee of issue ${issue.id}`, issue.organizationId, async () => {
    if (previous && previous !== assigneeUserId) await forget(issue, previous)
    if (!assigneeUserId || assigneeUserId === actorUserId) return
    const redated = previous === assigneeUserId
    const variant = `issue${redated ? '_redated' : ''}${byAgent ? '_agent' : ''}`
    await tell('annotation.assigned_to_you', issue, assigneeUserId, variant, actorUserId)
  })
}

export async function onIssueClosed(issue: NoticedIssue & { createdBy: string }, actorUserId: string): Promise<void> {
  await bestEffortInbox(`closing issue ${issue.id}`, issue.organizationId, async () => {
    await forget(issue)
    if (issue.createdBy !== actorUserId) await tell('annotation.activity', issue, issue.createdBy, 'issue_closed', actorUserId)
  })
}

export const onIssueDue = (issue: NoticedIssue & { dueOn: string; assigneeUserId: string }, reminder: DueReminder): Promise<void> =>
  tell('annotation.assigned_to_you', issue, issue.assigneeUserId, `issue_${reminder}`, null, remindedFor(reminder, issue.dueOn))
