import 'server-only'
import { reminderOn, type DueReminder } from '@/lib/annotations/due-day'
import { remindedFor } from '@/lib/annotations/attention'
import type { DueWindow } from '@/lib/annotations/due-repository'
import { userHoldsProjectPermission } from '@/lib/authz/project-membership'
import { readGroupPayloads } from '@/lib/inbox/repository'
import type { DueReminderCounts } from '@/lib/jobs-queue/types'
import { issueGroupKey, onIssueDue } from './notices'
import { listDueIssuesPage, type DueIssue } from './repository'

const PAGE = 100
const keyOf = (issue: DueIssue) => issueGroupKey('annotation.assigned_to_you', issue)

async function remind(issue: DueIssue, reminder: DueReminder, counts: DueReminderCounts): Promise<void> {
  const { organizationId, projectId, assigneeUserId } = issue
  if (!(await userHoldsProjectPermission({ organizationId }, projectId, assigneeUserId, 'project:view'))) {
    counts.unreachable += 1
    return
  }
  try {
    await onIssueDue(issue, reminder)
    if (reminder === 'overdue') counts.overdue += 1
    else counts.dueSoon += 1
  } catch (error) {
    counts.failed += 1
    console.warn(`[project-issues] could not remind the assignee of issue ${issue.id}:`, error)
  }
}

export async function remindOfDueIssues(organizationId: string, day: string, window: DueWindow, counts: DueReminderCounts): Promise<void> {
  let after: string | null = null
  for (;;) {
    const page: DueIssue[] = await listDueIssuesPage(organizationId, window, after, PAGE)
    const told = await readGroupPayloads(
      organizationId,
      page.map((issue) => ({ recipientUserId: issue.assigneeUserId, groupKey: keyOf(issue) }))
    )
    for (const issue of page) {
      counts.checked += 1
      const reminder = reminderOn(issue.dueOn, day)
      if (!reminder) continue
      if (told.get(`${issue.assigneeUserId}\n${keyOf(issue)}`)?.reminder === remindedFor(reminder, issue.dueOn)) counts.already += 1
      else await remind(issue, reminder, counts)
    }
    if (page.length < PAGE) return
    after = page.at(-1)?.id ?? null
  }
}
