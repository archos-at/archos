import 'server-only'
import { listDraftPathsInBackend } from '@/lib/conversations/draft-backend'
import { userHoldsProjectPermissionStrict } from '@/lib/authz/project-membership'
import type { TaskRun } from '@/lib/db/schema/task-model'
import { bestEffortInbox } from '@/lib/inbox/best-effort'
import { inboxGroupKey } from '@/lib/inbox/registry'
import { emitInboxItems } from '@/lib/inbox/service'
import { filesAResult, resultPaths } from './brief'
import { approverOf } from './brief-view'

export async function resultFilesOf(run: TaskRun): Promise<string[]> {
  const { brief } = run.plan
  if (!run.conversationId || !filesAResult(brief)) return []
  return resultPaths(brief.output.format, await listDraftPathsInBackend(run.conversationId))
}

export async function resultWaitsForApproval(run: TaskRun): Promise<boolean> {
  return (await resultFilesOf(run)).length > 0
}

/** A named approver who can no longer file into the project is replaced by the person the run belongs to. */
export async function withoutGoneApprover(run: TaskRun): Promise<Partial<Pick<TaskRun, 'plan'>>> {
  const { brief } = run.plan
  const approver = approverOf(run)
  if (!brief || approver === run.requesterUserId) return {}
  const mayFile = await userHoldsProjectPermissionStrict(run, run.projectId, approver, 'project:edit').catch(() => true)
  return mayFile ? {} : { plan: { ...run.plan, brief: { ...brief, approverUserId: run.requesterUserId } } }
}

export function awaitsApproval(run: TaskRun): { approverUserId: string } | null {
  return run.filingStatus === 'awaiting_approval' && run.review === null ? { approverUserId: approverOf(run) } : null
}

export const approvalGroupKey = (run: TaskRun): string =>
  inboxGroupKey('task_run.waiting', 'project', run.projectId, `approval:${run.id}`)

export async function announceApproval(run: TaskRun): Promise<void> {
  await bestEffortInbox(`asking for the approval of run ${run.id}`, run.organizationId, () =>
    emitInboxItems([
      {
        organizationId: run.organizationId,
        recipientUserId: approverOf(run),
        type: 'task_run.waiting',
        resourceType: 'project',
        resourceId: run.projectId,
        anchorId: run.id,
        actorUserId: null,
        groupKey: approvalGroupKey(run),
        payload: {
          subject: run.title,
          jobId: run.definitionId,
          runId: run.id,
          conversationId: run.conversationId,
          runMessageId: run.resultMessageId ?? run.runMessageId,
          taskId: run.id,
          variant: 'approval',
        },
      },
    ]),
  )
}
