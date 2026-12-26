import 'server-only'
import { ConflictError, ForbiddenError, UnprocessableError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { listDraftPathsInBackend } from '@/lib/conversations/draft-backend'
import { fileConversationDraft, type FiledConversationDraft } from '@/lib/conversations/draft-filing'
import type { NewTaskRun, TaskRun, TaskReview } from '@/lib/db/schema/task-model'
import { bestEffortInbox } from '@/lib/inbox/best-effort'
import { inboxGroupKey } from '@/lib/inbox/registry'
import { emitInboxItems, resolveInboxItemsFor } from '@/lib/inbox/service'
import { resolvePeople } from '@/lib/sharing/directory'
import { filesAResult, resultPaths } from './brief'
import { approverOf } from './brief-view'

type Filing = Pick<NewTaskRun, 'filingStatus' | 'filingDetail' | 'filedDocumentId'>

export async function resultFilesOf(run: TaskRun): Promise<string[]> {
  const { brief } = run.plan
  if (!run.conversationId || !filesAResult(brief)) return []
  return resultPaths(brief.output.format, await listDraftPathsInBackend(run.conversationId))
}

export async function resultWaitsForApproval(run: TaskRun): Promise<boolean> {
  return (await resultFilesOf(run)).length > 0
}

export function awaitsApproval(run: TaskRun): { approverUserId: string } | null {
  return run.filingStatus === 'awaiting_approval' && run.review === null ? { approverUserId: approverOf(run) } : null
}

const approvalGroupKey = (run: TaskRun): string =>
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

async function requireApprover(session: AuthorizedSession, run: TaskRun): Promise<void> {
  const approver = approverOf(run)
  if (approver === session.userId) return
  const stillHere = (await resolvePeople(session.organizationId, [approver])).has(approver)
  if (!stillHere && run.requesterUserId === session.userId) return
  throw new ForbiddenError('Only the person this task names may approve its result')
}

const datedName = (path: string, day: string): string => {
  const file = path.slice(path.lastIndexOf('/') + 1)
  const dot = file.lastIndexOf('.')
  return `${file.slice(0, dot)} ${day}${file.slice(dot)}`
}

const sameName = (error: unknown): boolean =>
  error instanceof ConflictError && (error.details as { reason?: string } | undefined)?.reason === 'same-name'

async function fileOne(
  session: AuthorizedSession,
  run: TaskRun,
  conversationId: string,
  path: string,
  request?: Request,
): Promise<FiledConversationDraft> {
  const folder = run.plan.brief?.folder ?? undefined
  try {
    return await fileConversationDraft(session, conversationId, { path, folder }, request)
  } catch (error) {
    if (!sameName(error)) throw error
    const name = datedName(path, run.createdAt.toISOString().slice(0, 10))
    return fileConversationDraft(session, conversationId, { path, folder, name, force: true }, request)
  }
}

async function fileResult(session: AuthorizedSession, run: TaskRun, request?: Request): Promise<Filing> {
  const paths = await resultFilesOf(run)
  if (!run.conversationId || paths.length === 0) {
    throw new UnprocessableError('The chat of this run no longer has a file to put into the project', {
      reason: 'no-result-file',
    })
  }
  const filed: FiledConversationDraft[] = []
  for (const path of paths) filed.push(await fileOne(session, run, run.conversationId, path, request))
  return { filingStatus: 'filed', filingDetail: null, filedDocumentId: filed[0].documentId }
}

export async function decideApproval(
  session: AuthorizedSession,
  run: TaskRun,
  decision: TaskReview,
  request?: Request,
): Promise<Filing | null> {
  if (run.filingStatus !== 'awaiting_approval') return null
  if (run.review !== null) throw new ConflictError('This result was already decided')
  await requireApprover(session, run)
  const filing = decision === 'accepted' ? await fileResult(session, run, request) : null
  await bestEffortInbox(`settling the approval of run ${run.id}`, run.organizationId, () =>
    resolveInboxItemsFor([
      { organizationId: run.organizationId, recipientUserId: approverOf(run), groupKey: approvalGroupKey(run) },
    ]),
  )
  return filing
}
