import 'server-only'
import { BadRequestError, ConflictError, NotFoundError, UpstreamError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { CHAT_PERMISSIONS } from '@/lib/authz/chat'
import { requireProjectAccess } from '@/lib/authz/projects'
import { normalizeAgentAnswerMetadata } from '@/lib/conversations/agent-answer-metadata'
import {
  findMessageInConversation,
  insertMessages,
  mergeMessageMetadata,
  writeMessageContent,
} from '@/lib/conversations/repository'
import type { Message } from '@/lib/db/schema/messages'
import type { TaskRun } from '@/lib/db/schema/task-model'
import { withPlatformAccess, withSystemReader } from '@/lib/db/tenant-context'
import { resolveConversationScope } from '@/lib/conversation-context'
import {
  cancelBackendJob,
  JobCancelError,
  type JobControlCaller,
} from '@/lib/jobs/backend-client'
import { jobScopeOf, signJobRequestContext } from '@/lib/jobs/request-envelope'
import { inboxGroupKey } from '@/lib/inbox/registry'
import { emitInboxItems, resolveInboxItemsFor } from '@/lib/inbox/service'
import { approverNames } from '@/lib/tasks/brief-view'
import { runApprovalOf } from '@/lib/tasks/list-projection'
import * as taskRepository from '@/lib/tasks/repository'
import { requireMaySeeSubject } from '@/lib/tasks/subject-access'
import { runMessageId } from '@/lib/tasks/task-thread'
import { isActiveTaskRunStatus } from '@/lib/tasks/task-vocabulary'
import { RUN_REPORT_MAX_CHARS, type RunViewQuery } from '@/lib/tasks/task-wire'
import { requireResourceAccess } from '@/lib/sharing/access'
import {
  applyRunLedgerAppend,
  applyRunLedgerFinish,
  emptyRunLedger,
  sanitizeRunLedger,
  sanitizeRunTitle,
} from './run-ledger'
import type { RunLedger, RunLedgerRequest, RunLedgerResponse, RunView } from './run-ledger-types'
import { isLiveStatus, runDisplayStatus } from './run-vocabulary'

export const RUN_LEDGER_METADATA_KEY = 'run_ledger'
export const RUN_TITLE_METADATA_KEY = 'run_title'

export interface CreateRunMessageOptions {
  title?: string | null
  at?: Date
}

export async function createRunMessage(
  conversationId: string,
  runId: string,
  options: CreateRunMessageOptions = {}
): Promise<Message> {
  const at = options.at ?? new Date()
  const id = runMessageId(runId)
  const title = sanitizeRunTitle(options.title)
  const [inserted] = await insertMessages([
    {
      id,
      conversationId,
      role: 'assistant',
      runId,
      content: '',
      metadata: {
        messageType: 'agent_response',
        [RUN_LEDGER_METADATA_KEY]: emptyRunLedger(runId, at),
        ...(title ? { [RUN_TITLE_METADATA_KEY]: title } : {}),
      },
      createdAt: at,
    },
  ])
  if (inserted) return inserted
  const existing = await findMessageInConversation(conversationId, id)
  if (!existing) throw new NotFoundError('The run message could not be created')
  return existing
}

async function loadRunForLedger(runId: string) {
  return withPlatformAccess(
    'run ledger: the worker names a run by id, before any organization is known',
    () => taskRepository.findRunById(runId)
  )
}

function storedLedger(message: Message): RunLedger | null {
  const metadata = (message.metadata ?? {}) as Record<string, unknown>
  return sanitizeRunLedger(metadata[RUN_LEDGER_METADATA_KEY])
}

function finishOutcome(op: Extract<RunLedgerRequest, { op: 'finish' }>) {
  if (op.result && op.error) {
    throw new BadRequestError('A finished run has a result or an error, never both')
  }
  if (op.result) return { result: op.result }
  if (op.error) return { error: op.error }
  throw new BadRequestError('A finished run must say what it produced or why it stopped')
}

export async function applyRunLedgerOp(
  runId: string,
  op: RunLedgerRequest,
  at: Date = new Date()
): Promise<RunLedgerResponse> {
  const { ledger } = await foldRunLedgerOp(runId, op, at, false)
  return { runId, ledger }
}

async function foldRunLedgerOp(
  runId: string,
  op: RunLedgerRequest,
  at: Date,
  onlyIfLive: boolean
): Promise<{ ledger: RunLedger; applied: boolean }> {
  const run = await loadRunForLedger(runId)
  if (!run) throw new NotFoundError('Unknown run')
  if (!run.conversationId || !run.runMessageId) {
    throw new NotFoundError('This run has no message to write a ledger into')
  }
  const conversationId = run.conversationId
  const messageId = run.runMessageId

  return withSystemReader(run.organizationId, 'run-ledger', async () => {
    let current = emptyRunLedger(runId, run.createdAt)
    let ledger = current
    let applied = false
    const stored = await mergeMessageMetadata(conversationId, messageId, (metadata) => {
      current = sanitizeRunLedger(metadata[RUN_LEDGER_METADATA_KEY]) ?? current
      ledger = current
      if (onlyIfLive && !isLiveStatus(runDisplayStatus(current))) return null
      const next =
        op.op === 'append'
          ? applyRunLedgerAppend(current, op, at)
          : applyRunLedgerFinish(current, finishOutcome(op), at)
      ledger = sanitizeRunLedger(next) ?? current
      applied = true
      return { [RUN_LEDGER_METADATA_KEY]: ledger }
    })
    if (!stored) throw new NotFoundError('This run has no message to write a ledger into')
    if (!onlyIfLive) await markStartedIfQueued(run, at)
    await notifyWaiting(run, current, ledger)
    return { ledger, applied }
  })
}

async function markStartedIfQueued(run: TaskRun, at: Date): Promise<void> {
  if (run.status !== 'queued') return
  try {
    await taskRepository.markRunStarted(run.id, run.organizationId, at)
  } catch (error) {
    console.warn('[runs] could not move run', run.id, 'from queued to running', error)
  }
}

export interface RunEnding {
  status: 'success' | 'failure' | 'interrupted'
  error?: string | null
}

const DEFAULT_FAILURE_REASON = 'Der Lauf ist fehlgeschlagen.'

export function ledgerOpForEnding(ending: RunEnding, at: Date): RunLedgerRequest {
  if (ending.status === 'success') return { op: 'finish', result: { filedAt: at.toISOString() } }
  if (ending.status === 'interrupted') return { op: 'append', status: 'cancelled' }
  return { op: 'finish', error: { reason: (ending.error || DEFAULT_FAILURE_REASON).slice(0, 400) } }
}

export async function settleRunLedger(
  run: Pick<TaskRun, 'id' | 'conversationId' | 'runMessageId'>,
  ending: RunEnding,
  at: Date = new Date()
): Promise<boolean> {
  if (!run.conversationId || !run.runMessageId) return false
  try {
    const { applied } = await foldRunLedgerOp(run.id, ledgerOpForEnding(ending, at), at, true)
    return applied
  } catch (error) {
    if (!(error instanceof NotFoundError)) throw error
    return false
  }
}

async function notifyWaiting(run: TaskRun, before: RunLedger, after: RunLedger): Promise<void> {
  const wasWaiting = runDisplayStatus(before) === 'waiting'
  const isWaiting = runDisplayStatus(after) === 'waiting'
  if (wasWaiting === isWaiting) return
  const groupKey = inboxGroupKey('task_run.waiting', 'project', run.projectId, run.id)
  try {
    if (!isWaiting) {
      await resolveInboxItemsFor([{ organizationId: run.organizationId, recipientUserId: run.requesterUserId, groupKey }])
      return
    }
    await emitInboxItems([
      {
        organizationId: run.organizationId,
        recipientUserId: run.requesterUserId,
        type: 'task_run.waiting',
        resourceType: 'project',
        resourceId: run.projectId,
        anchorId: run.id,
        actorUserId: null,
        groupKey,
        payload: {
          subject: run.title,
          jobId: run.definitionId,
          runId: run.id,
          conversationId: run.conversationId,
          runMessageId: run.runMessageId,
          taskId: run.id,
        },
      },
    ])
  } catch (err) {
    console.warn('[runs] could not update the waiting row for run', run.id, err)
  }
}

export async function findRunMessageByBackendJobId(
  backendJobId: string
): Promise<{ runId: string; conversationId: string; messageId: string } | null> {
  const run = await withPlatformAccess(
    'run message lookup: the worker names a run by its backend job id, before any organization is known',
    () => taskRepository.findRunByBackendJobId(backendJobId)
  )
  if (!run?.conversationId || !run.runMessageId) return null
  return { runId: run.id, conversationId: run.conversationId, messageId: run.runMessageId }
}

export async function writeRunReport(
  backendJobId: string,
  report: { content: string; metadata?: Record<string, unknown> }
): Promise<{ runId: string; conversationId: string; messageId: string }> {
  const target = await findRunMessageByBackendJobId(backendJobId)
  if (!target) throw new NotFoundError('This run has no message to write a report into')

  const run = await loadRunForLedger(target.runId)
  if (!run) throw new NotFoundError('Unknown run')

  return withSystemReader(run.organizationId, 'run-ledger', async () => {
    const written = await writeMessageContent(
      target.conversationId,
      target.messageId,
      report.content,
      normalizeAgentAnswerMetadata(report.metadata ?? {}) ?? {}
    )
    if (!written) throw new NotFoundError('This run has no message to write a report into')
    return target
  })
}

export async function readRunMessage(
  run: Pick<TaskRun, 'organizationId' | 'conversationId' | 'runMessageId'>
): Promise<{ content: string; ledger: RunLedger | null } | null> {
  const { conversationId, runMessageId } = run
  if (!conversationId || !runMessageId) return null
  const message = await withSystemReader(run.organizationId, 'run-ledger', () =>
    findMessageInConversation(conversationId, runMessageId)
  )
  if (!message) return null
  return { content: message.content ?? '', ledger: storedLedger(message) }
}

export async function getRunView(
  session: AuthorizedSession,
  projectId: string,
  runId: string,
  query: RunViewQuery = {}
): Promise<RunView> {
  await requireProjectAccess(session, projectId, 'project:view', { unavailableWhenUnread: true })
  const run = await taskRepository.findRunInProject(runId, projectId, session.organizationId)
  if (!run) throw new NotFoundError('Unknown run')
  await requireMaySeeSubject(session, projectId, run, 'Unknown run')
  const message = await runMessageOf(run)
  const result = await resultMessageOf(run, message)
  const view: RunView = {
    ...viewOf(run, message),
    report: await reportOf(session, run, result),
    ...(run.filingStatus ? { approval: runApprovalOf(run, await approverNames(run.organizationId, [run])) } : {}),
  }
  if (query.include === 'stream') return { ...view, backendJobId: run.backendJobId }
  if (query.include === 'times') return { ...view, createdAt: run.createdAt.toISOString(), updatedAt: run.updatedAt.toISOString() }
  return view
}

async function runMessageOf(run: TaskRun): Promise<Message | null> {
  return run.conversationId && run.runMessageId
    ? findMessageInConversation(run.conversationId, run.runMessageId)
    : null
}

async function resultMessageOf(run: TaskRun, runMessage: Message | null): Promise<Message | null> {
  return run.conversationId && run.resultMessageId
    ? findMessageInConversation(run.conversationId, run.resultMessageId)
    : runMessage
}

function viewOf(run: TaskRun, message: Message | null): RunView {
  return {
    runId: run.id,
    taskId: run.definitionId,
    conversationId: run.conversationId,
    messageId: run.runMessageId,
    status: run.status,
    ledger: message ? storedLedger(message) : null,
  }
}

async function reportOf(
  session: AuthorizedSession,
  run: TaskRun,
  message: Message | null
): Promise<NonNullable<RunView['report']>> {
  const content = message?.content?.trim() ?? ''
  const mayRead =
    content.length > 0 && run.conversationId
      ? await requireResourceAccess(session, 'conversation', run.conversationId, 'viewer').then(
          () => true,
          () => false
        )
      : false
  const text = mayRead ? content : null
  return {
    text: text === null ? null : text.slice(0, RUN_REPORT_MAX_CHARS),
    truncated: text !== null && text.length > RUN_REPORT_MAX_CHARS,
    filedDocumentId: run.filedDocumentId ?? null,
  }
}

async function runView(run: TaskRun): Promise<RunView> {
  return viewOf(run, await runMessageOf(run))
}

async function requireRunActor(
  session: AuthorizedSession,
  projectId: string,
  runId: string
): Promise<TaskRun> {
  await requireProjectAccess(session, projectId, 'project:view')
  const access = await requireProjectAccess(session, projectId, CHAT_PERMISSIONS)
  const run = await taskRepository.findRunInProject(runId, projectId, session.organizationId)
  if (!run) throw new NotFoundError('Unknown run')
  if (access.readsBecauseClosed && run.requesterUserId !== session.userId) throw new NotFoundError('Unknown run')
  await requireMaySeeSubject(session, projectId, run, 'Unknown run')
  return run
}

async function jobControlCaller(
  session: AuthorizedSession,
  projectId: string
): Promise<JobControlCaller> {
  const scope = jobScopeOf(await resolveConversationScope(session, { projectId, kind: 'run' }))
  return {
    accessToken: session.accessToken ?? null,
    contextHeaders: signJobRequestContext(session, scope),
  }
}

export async function cancelRun(
  session: AuthorizedSession,
  projectId: string,
  runId: string
): Promise<RunView> {
  const run = await requireRunActor(session, projectId, runId)
  if (!isActiveTaskRunStatus(run.status)) throw new ConflictError('This run has already ended')
  if (run.status === 'waiting') {
    const ended = await taskRepository.closeActiveRun(run.id, run.organizationId, { status: 'interrupted', error: null })
    if (!ended) throw new ConflictError('This run has already ended')
    await settleRunLedger(ended, { status: 'interrupted' })
    return runView(ended)
  }
  if (!run.backendJobId) throw new ConflictError('This run has no backend job to cancel')

  try {
    await cancelBackendJob(run.backendJobId, await jobControlCaller(session, projectId))
  } catch (error) {
    if (!(error instanceof JobCancelError)) throw error
    if (error.status === 400) throw new ConflictError('This run has already ended')
    if (error.status === 404) throw new NotFoundError('Unknown run')
    throw new UpstreamError('The run could not be cancelled')
  }
  return runView(run)
}
