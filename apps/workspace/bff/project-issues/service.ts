import 'server-only'
import { captureServer } from '@/lib/analytics/posthog-server'
import { actingReaderIsAgent } from '@/lib/agent-api/acting-session'
import { answerPoint } from '@/lib/annotations/answer-point'
import { ApiError, ConflictError, ForbiddenError, NotFoundError, UnprocessableError } from '@/lib/api/errors'
import { withAssigneeNamed } from '@/lib/auth/me'
import type { AuthorizedSession } from '@/lib/auth/types'
import { DOCUMENT_WRITE_PERMISSIONS } from '@/lib/authz/folder-access-rule'
import { getHiddenFolderIds } from '@/lib/authz/folder-access'
import { userHoldsAnyProjectPermission } from '@/lib/authz/any-project-permission'
import { PERMISSION_CHECKS_AT_ONCE, userHoldsProjectPermission } from '@/lib/authz/project-membership'
import { requireProjectAccess } from '@/lib/authz/projects'
import { assertMayWidenConversation } from '@/lib/conversations/audience-widening'
import { findMessageInConversation } from '@/lib/conversations/repository'
import { findDocumentTenancy } from '@/lib/documents/repository'
import { isUuid } from '@/lib/ids'
import type { ProjectIssueReplyRow } from '@/lib/db/schema/project-issue-replies'
import type { ProjectIssueRow } from '@/lib/db/schema/project-issues'
import { requireResourceAccess, resolveResourceAccess } from '@/lib/sharing/access'
import { roleSatisfies } from '@/lib/sharing/registry'
import { loadOrganizationDirectory } from '@/lib/sharing/directory'
import type { DirectoryPerson } from '@/lib/sharing/types'
import { inPool } from '@/lib/utils/in-pool'
import { onIssueClosed, onIssueHeld, onIssueReplied, onIssueReworded } from './notices'
import {
  AnswerAlreadyHandedOverError,
  findProjectIssue,
  insertIssueReply,
  insertProjectIssue,
  listIssueReplies,
  listIssuesOfConversation,
  listProjectIssues,
  TooManyOpenIssuesError,
  TooManyRepliesError,
  updateProjectIssue,
  type ProjectIssueChanges,
  type ProjectIssueFilter,
} from './repository'
import { ISSUE_REFUSAL, MAX_OPEN_PROJECT_ISSUES, MAX_REPLIES_PER_ISSUE } from './vocabulary'
import type {
  CreateIssueReplyRequest,
  CreateProjectIssueRequest,
  HandedAnswer,
  IssueAssignee,
  IssueOfAnswer,
  IssueReplyView,
  ProjectIssueDetail,
  ProjectIssueView,
  UpdateProjectIssueRequest,
} from './wire'
import { isRecord } from '@/lib/agent-api/json-record'

type Directory = ReadonlyMap<string, DirectoryPerson>

const nameOf = (directory: Directory, userId: string | null): string | null =>
  userId ? (directory.get(userId)?.name ?? null) : null

function toView(row: ProjectIssueRow, directory: Directory): ProjectIssueView {
  return {
    id: row.id,
    projectId: row.projectId,
    number: Number(row.number),
    body: row.body,
    status: row.status,
    assigneeUserId: row.assigneeUserId,
    assigneeName: nameOf(directory, row.assigneeUserId),
    dueOn: row.dueOn,
    createdBy: row.createdBy,
    createdByName: nameOf(directory, row.createdBy),
    createdAt: row.createdAt.toISOString(),
    closedByName: nameOf(directory, row.closedBy),
    closedAt: row.closedAt?.toISOString() ?? null,
  }
}

const toReply = (row: ProjectIssueReplyRow, directory: Directory): IssueReplyView => ({
  id: row.id,
  body: row.body,
  createdBy: row.createdBy,
  createdByName: nameOf(directory, row.createdBy),
  byAgent: row.byAgent,
  createdAt: row.createdAt.toISOString(),
})

const requireIssueWrite = (session: AuthorizedSession, projectId: string) =>
  requireProjectAccess(session, projectId, DOCUMENT_WRITE_PERMISSIONS)

async function refusedAsNo<T>(read: Promise<T>): Promise<T | null> {
  try {
    return await read
  } catch (error) {
    if (error instanceof ApiError && [403, 404, 409].includes(error.status)) return null
    throw error
  }
}

const maySettle = (organizationId: string, projectId: string, userId: string): Promise<boolean> =>
  userHoldsAnyProjectPermission({ organizationId }, projectId, userId, DOCUMENT_WRITE_PERMISSIONS)

async function requireAssignee(session: AuthorizedSession, projectId: string, userId: string): Promise<void> {
  if (await maySettle(session.organizationId, projectId, userId)) return
  throw new UnprocessableError('That person cannot settle issues in this project.', {
    field: 'assigneeUserId',
    reason: ISSUE_REFUSAL.assigneeCannotAnswer,
  })
}

export async function listIssueAssignees(session: AuthorizedSession, projectId: string): Promise<IssueAssignee[]> {
  await requireIssueWrite(session, projectId)
  const people = [...(await loadOrganizationDirectory(session.organizationId)).values()]
  const allowed = await inPool(people, PERMISSION_CHECKS_AT_ONCE, (person) => maySettle(session.organizationId, projectId, person.userId))
  return people
    .filter((_, index) => allowed[index])
    .map(({ userId, name, email }) => ({ userId, name, email, you: userId === session.userId }))
    .sort((a, b) => Number(b.you) - Number(a.you) || a.name.localeCompare(b.name))
}

/** What the project may read of an answer: refused where making the whole chat visible to the project would be. */
async function requireAnswerForProject(session: AuthorizedSession, conversationId: string): Promise<void> {
  try {
    await assertMayWidenConversation(session, conversationId, { kind: 'visibility' })
  } catch (error) {
    if (!(error instanceof ConflictError)) throw error
    throw new ConflictError('This answer draws on material not everyone in the project may open, so it cannot be handed over.', {
      reason: ISSUE_REFUSAL.notForTheProject,
    })
  }
}

const SHOWN_WITH_AN_ANSWER = ['citations', 'cards'] as const

function handedAnswer(message: { content: string; metadata: unknown; createdAt: Date }): HandedAnswer {
  const stored = isRecord(message.metadata) ? message.metadata : {}
  return {
    content: message.content,
    answeredAt: message.createdAt.toISOString(),
    metadata: Object.fromEntries(SHOWN_WITH_AN_ANSWER.flatMap((key) => (stored[key] === undefined ? [] : [[key, stored[key]]]))),
  }
}

export async function handOverAnswer(
  session: AuthorizedSession,
  projectId: string,
  request: CreateProjectIssueRequest
): Promise<{ issue: ProjectIssueView }> {
  const input = withAssigneeNamed(request, session)
  await requireIssueWrite(session, projectId)
  const access = await requireResourceAccess(session, 'conversation', input.conversationId, 'viewer')
  if (!roleSatisfies(access.role, 'collaborator')) {
    throw new ForbiddenError('A person who only reads this chat cannot hand its answers over.', { reason: ISSUE_REFUSAL.readsOnly })
  }
  if (access.container.projectId !== projectId) throw new NotFoundError('No chat of this project has that id.')
  const message = await findMessageInConversation(input.conversationId, input.messageId)
  if (!message || message.role !== 'assistant') throw new NotFoundError('No answer of this conversation has that id.')
  await requireAnswerForProject(session, input.conversationId)
  const assigneeUserId = input.assigneeUserId ?? null
  if (assigneeUserId) await requireAssignee(session, projectId, assigneeUserId)
  const answer = handedAnswer(message)
  const body = input.body ?? answerPoint(answer.content, answer.metadata.cards, new Set())
  if (!body) throw new UnprocessableError('The answer has no text to hand over: send body.', { reason: ISSUE_REFUSAL.noText })
  const values = {
    organizationId: session.organizationId,
    projectId,
    body,
    assigneeUserId,
    dueOn: input.dueOn ?? null,
    createdBy: session.userId,
    conversationId: input.conversationId,
    answerMessageId: message.id,
    answer,
  }
  const row = await insertProjectIssue(values, { again: input.again === true }).catch((error: unknown) => {
    if (error instanceof AnswerAlreadyHandedOverError) {
      throw new ConflictError('This text of this answer is already an open point. Ask the person, then send `again: true` to hand it over once more. Another finding of the same answer needs its own `body`.', {
        reason: ISSUE_REFUSAL.alreadyHandedOver,
      })
    }
    if (!(error instanceof TooManyOpenIssuesError)) throw error
    throw new UnprocessableError(`A project carries at most ${MAX_OPEN_PROJECT_ISSUES} open issues from chats.`, { reason: ISSUE_REFUSAL.tooMany })
  })
  const byAgent = actingReaderIsAgent()
  captureServer({
    event: 'project_issue_created',
    distinctId: session.userId,
    organizationId: session.organizationId,
    properties: { project_id: projectId, assigned: assigneeUserId !== null, to_self: assigneeUserId === session.userId, dated: row.dueOn !== null, by_agent: byAgent },
  })
  await onIssueHeld(row, { assigneeUserId, previous: null, actorUserId: session.userId, byAgent })
  return { issue: toView(row, await loadOrganizationDirectory(session.organizationId)) }
}

function citedDocumentIds(answer: HandedAnswer): string[] {
  const { citations } = answer.metadata
  const sources = isRecord(citations) && Array.isArray(citations.sources) ? citations.sources : []
  const ids = sources.map((source) => (isRecord(source) ? source.stored_document_id : null))
  return [...new Set(ids.filter((id): id is string => typeof id === 'string' && isUuid(id)))]
}

/** A folder restricted after the handover closes the answers that cite it, for whoever may not open it. */
async function citesHiddenFolder(session: AuthorizedSession, projectId: string, answer: HandedAnswer): Promise<boolean> {
  const cited = citedDocumentIds(answer)
  if (cited.length === 0) return false
  const hidden = new Set(await getHiddenFolderIds(session, projectId))
  if (hidden.size === 0) return false
  const documents = await inPool(cited, PERMISSION_CHECKS_AT_ONCE, findDocumentTenancy)
  return documents.some((doc) => doc !== null && doc.projectId === projectId && doc.folderId !== null && hidden.has(doc.folderId))
}

async function chatOf(session: AuthorizedSession, row: ProjectIssueRow): Promise<ProjectIssueDetail['chat']> {
  const { conversationId, answerMessageId } = row
  if (!conversationId || !answerMessageId) return null
  const access = await refusedAsNo(resolveResourceAccess(session, 'conversation', conversationId))
  return access?.role && !access.contentLocked ? { conversationId, messageId: answerMessageId } : null
}

export async function readProjectIssue(session: AuthorizedSession, projectId: string, issueId: string): Promise<ProjectIssueDetail> {
  await requireProjectAccess(session, projectId, 'project:view')
  const row = await findProjectIssue(session.organizationId, projectId, issueId)
  if (!row) throw new NotFoundError()
  const [directory, writes, chat, withheld, replies] = await Promise.all([
    loadOrganizationDirectory(session.organizationId),
    refusedAsNo(requireIssueWrite(session, projectId)),
    chatOf(session, row),
    row.answer ? citesHiddenFolder(session, projectId, row.answer) : false,
    listIssueReplies(session.organizationId, row.id),
  ])
  return {
    issue: toView(row, directory),
    canChange: writes !== null,
    replies: replies.map((reply) => toReply(reply, directory)),
    answer: withheld ? null : row.answer,
    answerWithheld: withheld,
    chat,
  }
}

const movedOn = () => new ConflictError('Somebody changed this issue a moment ago. Read it again.', { reason: ISSUE_REFUSAL.moved })

export async function changeProjectIssue(
  session: AuthorizedSession,
  projectId: string,
  issueId: string,
  request: UpdateProjectIssueRequest
): Promise<{ issue: ProjectIssueView }> {
  const input = withAssigneeNamed(request, session)
  await requireIssueWrite(session, projectId)
  const existing = await findProjectIssue(session.organizationId, projectId, issueId)
  if (!existing) throw new NotFoundError()
  if (input.expectedStatus && input.expectedStatus !== existing.status) throw movedOn()
  if (input.assigneeUserId) await requireAssignee(session, projectId, input.assigneeUserId)
  const moves = input.status !== undefined && input.status !== existing.status
  const changes: ProjectIssueChanges = {
    ...(input.body !== undefined && { body: input.body }),
    ...(input.assigneeUserId !== undefined && { assigneeUserId: input.assigneeUserId }),
    ...(input.dueOn !== undefined && { dueOn: input.dueOn }),
    ...(moves && {
      status: input.status,
      ...(input.status === 'open' ? { closedBy: null, closedAt: null } : { closedBy: session.userId, closedAt: new Date() }),
    }),
  }
  const row = await updateProjectIssue(session.organizationId, projectId, issueId, existing.status, changes)
  if (!row) throw movedOn()
  if (row.status !== 'open' && moves) {
    captureServer({
      event: 'project_issue_closed',
      distinctId: session.userId,
      organizationId: session.organizationId,
      properties: { project_id: projectId, status: row.status, by_agent: actingReaderIsAgent() },
    })
    await onIssueClosed(row, row.status, session.userId)
  } else if (row.status === 'open' && (moves || row.assigneeUserId !== existing.assigneeUserId || row.dueOn !== existing.dueOn)) {
    await onIssueHeld(row, {
      assigneeUserId: row.assigneeUserId,
      previous: moves ? null : existing.assigneeUserId,
      actorUserId: session.userId,
      byAgent: actingReaderIsAgent(),
    })
  }
  if (row.status === 'open' && row.body !== existing.body) await onIssueReworded(row)
  return { issue: toView(row, await loadOrganizationDirectory(session.organizationId)) }
}

export async function replyToIssue(
  session: AuthorizedSession,
  projectId: string,
  issueId: string,
  input: CreateIssueReplyRequest
): Promise<{ reply: IssueReplyView }> {
  await requireIssueWrite(session, projectId)
  const issue = await findProjectIssue(session.organizationId, projectId, issueId)
  if (!issue) throw new NotFoundError()
  const byAgent = actingReaderIsAgent()
  const row = await insertIssueReply({
    organizationId: session.organizationId,
    issueId: issue.id,
    body: input.body,
    createdBy: session.userId,
    byAgent,
  }).catch((error: unknown) => {
    if (!(error instanceof TooManyRepliesError)) throw error
    throw new UnprocessableError(`An issue carries at most ${MAX_REPLIES_PER_ISSUE} replies.`)
  })
  captureServer({
    event: 'project_issue_replied',
    distinctId: session.userId,
    organizationId: session.organizationId,
    properties: { project_id: projectId, by_agent: byAgent },
  })
  const inThread = [issue.createdBy, issue.assigneeUserId, ...(await listIssueReplies(session.organizationId, issue.id)).map((reply) => reply.createdBy)]
  const others = [...new Set(inThread)].filter((userId): userId is string => userId !== null && userId !== session.userId)
  const reading = await inPool(others, PERMISSION_CHECKS_AT_ONCE, (userId) =>
    userHoldsProjectPermission({ organizationId: session.organizationId }, projectId, userId, 'project:view')
  )
  await onIssueReplied(issue, { text: row.body, recipients: others.filter((_, index) => reading[index]), actorUserId: session.userId, byAgent })
  return { reply: toReply(row, await loadOrganizationDirectory(session.organizationId)) }
}

export async function listIssuesOfChat(session: AuthorizedSession, projectId: string, conversationId: string): Promise<IssueOfAnswer[]> {
  await requireProjectAccess(session, projectId, 'project:view')
  await requireResourceAccess(session, 'conversation', conversationId, 'viewer')
  const rows = await listIssuesOfConversation(session.organizationId, projectId, conversationId)
  if (rows.length === 0) return []
  const directory = await loadOrganizationDirectory(session.organizationId)
  return rows.flatMap((row) => (row.answerMessageId ? [{ ...toView(row, directory), messageId: row.answerMessageId }] : []))
}

export async function issuesOfViewableProjects(
  session: AuthorizedSession,
  projectIds: readonly string[],
  filter: ProjectIssueFilter
): Promise<ProjectIssueView[]> {
  const rows = await listProjectIssues(session.organizationId, projectIds, filter)
  if (rows.length === 0) return []
  const directory = await loadOrganizationDirectory(session.organizationId)
  return rows.map((row) => toView(row, directory))
}
