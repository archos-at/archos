import 'server-only'
import { ConflictError, ForbiddenError, NotFoundError, UnprocessableError } from '@/lib/api/errors'
import { recordAuditEvent } from '@/lib/audit/service'
import type { AuthorizedSession } from '@/lib/auth/types'
import { userHoldsProjectPermissionStrict } from '@/lib/authz/project-membership'
import { requireProjectAccess } from '@/lib/authz/projects'
import { fileConversationDraft, type FiledConversationDraft } from '@/lib/conversations/draft-filing'
import type { NewTaskRun, TaskReview, TaskRun } from '@/lib/db/schema/task-model'
import { bestEffortInbox } from '@/lib/inbox/best-effort'
import { resolveInboxItemsFor } from '@/lib/inbox/service'
import { approvalGroupKey, resultFilesOf } from './approval'
import { filesAResult } from './brief'
import { approverOf } from './brief-view'
import * as repository from './repository'
import { requireMaySeeSubject } from './subject-access'
import { isActiveTaskRunStatus } from './task-vocabulary'
import type { ReviewTaskInput } from './types'

type Filing = Pick<NewTaskRun, 'filingStatus' | 'filingDetail' | 'filedDocumentId'> & Partial<Pick<NewTaskRun, 'plan'>>

async function requireApprover(session: AuthorizedSession, run: TaskRun): Promise<void> {
  const approver = approverOf(run)
  if (approver === session.userId) return
  const steppingIn = run.requesterUserId === session.userId
  if (steppingIn && !(await userHoldsProjectPermissionStrict(session, run.projectId, approver, 'project:edit'))) return
  throw new ForbiddenError('Only the person this task names may approve its result')
}

const datedName = (path: string, day: string): string => {
  const file = path.slice(path.lastIndexOf('/') + 1)
  const dot = file.lastIndexOf('.')
  return `${file.slice(0, dot)} ${day}${file.slice(dot)}`
}

const sameName = (error: unknown): boolean =>
  error instanceof ConflictError && (error.details as { reason?: string } | undefined)?.reason === 'same-name'

interface FilingOptions {
  request?: Request
  /** The approver confirmed that a result drawn from restricted folders may go to everyone in the project. */
  release?: boolean
  /** The agreed folder is gone, and the approver chose the project files instead. */
  intoProjectFiles?: boolean
}

async function fileOne(
  session: AuthorizedSession,
  run: TaskRun,
  conversationId: string,
  path: string,
  { request, release }: FilingOptions,
): Promise<FiledConversationDraft> {
  const folder = run.plan.brief?.folder ?? undefined
  try {
    return await fileConversationDraft(session, conversationId, { path, folder, release }, request)
  } catch (error) {
    if (!sameName(error)) throw error
    const name = datedName(path, run.createdAt.toISOString().slice(0, 10))
    return fileConversationDraft(session, conversationId, { path, folder, name, release, force: true }, request)
  }
}

function withoutItsFolder(run: TaskRun): TaskRun {
  const { brief } = run.plan
  return brief ? { ...run, plan: { ...run.plan, brief: { ...brief, folder: null } } } : run
}

async function fileResult(session: AuthorizedSession, agreed: TaskRun, options: FilingOptions): Promise<Filing> {
  const run = options.intoProjectFiles ? withoutItsFolder(agreed) : agreed
  const paths = await resultFilesOf(run)
  if (!run.conversationId || paths.length === 0) {
    throw new UnprocessableError('The chat of this run no longer has a file to put into the project', {
      reason: 'no-result-file',
    })
  }
  const filed: FiledConversationDraft[] = []
  for (const path of paths) filed.push(await fileOne(session, run, run.conversationId, path, options))
  return { filingStatus: 'filed', filingDetail: null, filedDocumentId: filed[0].documentId, ...(run === agreed ? {} : { plan: run.plan }) }
}

export async function decideApproval(
  session: AuthorizedSession,
  run: TaskRun,
  decision: TaskReview,
  options: FilingOptions = {},
): Promise<Filing | null> {
  const decided = run.review !== null
  if (decided && run.filingStatus === 'filed' && filesAResult(run.plan.brief)) throw new ConflictError('This result was already decided')
  if (run.filingStatus !== 'awaiting_approval') return null
  if (decided) throw new ConflictError('This result was already decided')
  await requireApprover(session, run)
  const filing = decision === 'accepted' ? await fileResult(session, run, options) : null
  await bestEffortInbox(`settling the approval of run ${run.id}`, run.organizationId, () =>
    resolveInboxItemsFor([
      { organizationId: run.organizationId, recipientUserId: approverOf(run), groupKey: approvalGroupKey(run) },
    ]),
  )
  return filing
}

export async function reviewTask(
  session: AuthorizedSession,
  projectId: string,
  runId: string,
  input: ReviewTaskInput,
  request?: Request,
): Promise<TaskRun> {
  await requireProjectAccess(session, projectId, 'project:edit')
  const run = await repository.findRunInProject(runId, projectId, session.organizationId)
  if (!run) throw new NotFoundError('Task run not found')
  await requireMaySeeSubject(session, projectId, run)
  if (isActiveTaskRunStatus(run.status)) {
    throw new ConflictError('A task run can only be reviewed once it has finished')
  }

  const reason = input.reason?.trim() || null
  const filing = await decideApproval(session, run, input.decision, { request, release: input.release, intoProjectFiles: input.intoProjectFiles })
  const reviewed = await repository.updateRun(run.id, session.organizationId, {
    ...filing,
    review: input.decision,
    reviewReason: reason,
    reviewedBy: session.userId,
    reviewedAt: new Date(),
  })
  if (!reviewed) throw new NotFoundError('Task run not found')

  await recordAuditEvent({
    organizationId: session.organizationId,
    actor: { userId: session.userId, email: session.email },
    action: 'task.reviewed',
    targetType: 'task',
    targetId: run.id,
    metadata: { projectId, kind: run.kind, decision: input.decision, withReason: reason !== null },
    request,
  })
  return reviewed
}
