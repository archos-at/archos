import 'server-only'
import { BadRequestError, ConflictError, NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { recordAuditEvent } from '@/lib/audit/service'
import { DOCUMENT_WRITE_PERMISSIONS, getHiddenFolderIds } from '@/lib/authz/folder-access'
import { requireProjectAccess } from '@/lib/authz/projects'
import type { ProjectTopicRow } from '@/lib/db/schema/project-topics'
import { requireInboundMailEnabled } from '@/lib/inbound-mail/access'
import { findVisibleThread } from '@/lib/mail-thread/repository'
import { loadPartyBook, partyLabelView } from '@/lib/project-parties/party-book'
import { lendsParty, partyOfSender } from '@/lib/project-parties/resolve'
import { loadOrganizationDirectory } from '@/lib/sharing/directory'
import type {
  ProjectTopicCreateBody,
  ProjectTopicMergeBody,
  ProjectTopicPageView,
  ProjectTopicsView,
  ProjectTopicSplitBody,
  ProjectTopicUpdateBody,
  ProjectTopicView,
  TopicMailView,
} from './project-topics-wire'
import {
  deleteTopic,
  findEntryThread,
  findTopic,
  findTopicMails,
  insertTopic,
  linkEntry,
  linkThread,
  loadTopics,
  mergeTopics,
  splitTopic,
  unlinkEntry,
  unlinkThread,
  updateTopic,
  type LinkTarget,
  type TopicMailRow,
} from './repository'
import { TOPIC_AGREEMENTS_LIMIT, TOPIC_MAILS_LIMIT, topicTags } from './topic-vocabulary'
import { agreementsView } from './agreement-view'
import { listAgreements, topicHasAgreedState } from './agreements-repository'

export const TOPIC_WRITE_PERMISSIONS = DOCUMENT_WRITE_PERMISSIONS

export const topicView = (topic: ProjectTopicRow): ProjectTopicView => ({
  id: topic.id,
  name: topic.name,
  definition: topic.definition,
  tags: topic.tags,
})

export async function requireReader(session: AuthorizedSession, projectId: string): Promise<void> {
  requireInboundMailEnabled(session)
  await requireProjectAccess(session, projectId, 'project:view')
}

export async function requireWriter(session: AuthorizedSession, projectId: string): Promise<void> {
  requireInboundMailEnabled(session)
  await requireProjectAccess(session, projectId, TOPIC_WRITE_PERMISSIONS)
}

export async function mayEditTopics(session: AuthorizedSession, projectId: string): Promise<boolean> {
  return requireProjectAccess(session, projectId, TOPIC_WRITE_PERMISSIONS).then(
    () => true,
    () => false,
  )
}

export type TopicAuditAction =
  | 'project.topic.added'
  | 'project.topic.changed'
  | 'project.topic.deleted'
  | 'project.topic.merged'
  | 'project.topic.split'
  | 'project.topic.thread_linked'
  | 'project.topic.thread_unlinked'
  | 'project.topic.mail_linked'
  | 'project.topic.mail_unlinked'
  | 'project.topic.agreement_marked'
  | 'project.topic.agreement_confirmed'
  | 'project.topic.agreement_revoked'

export async function audit(
  session: AuthorizedSession,
  projectId: string,
  action: TopicAuditAction,
  metadata: Record<string, string | number | boolean>,
  request?: Request,
): Promise<void> {
  await recordAuditEvent({
    organizationId: session.organizationId,
    actor: { userId: session.userId, email: session.email },
    action,
    targetType: 'project',
    targetId: projectId,
    metadata,
    request,
  })
}

const nameTaken = () => new ConflictError('A topic of this name exists in the project', { reason: 'topic-name-taken' })
const topicGone = () => new NotFoundError('Topic not found')

export async function requireTopic(session: AuthorizedSession, projectId: string, topicId: string): Promise<ProjectTopicRow> {
  const topic = await findTopic(session.organizationId, projectId, topicId)
  if (!topic) throw topicGone()
  return topic
}

export async function getProjectTopics(session: AuthorizedSession, projectId: string): Promise<ProjectTopicsView> {
  await requireReader(session, projectId)
  const [topics, canEdit] = await Promise.all([loadTopics(session.organizationId, projectId), mayEditTopics(session, projectId)])
  return { topics: topics.map(topicView), canEdit }
}

export async function addProjectTopic(session: AuthorizedSession, projectId: string, body: ProjectTopicCreateBody, request?: Request): Promise<ProjectTopicView> {
  await requireWriter(session, projectId)
  const row = await insertTopic(session.organizationId, projectId, session.userId, {
    name: body.name,
    definition: body.definition ?? null,
    tags: topicTags(body.tags),
  })
  if (!row) throw nameTaken()
  await audit(session, projectId, 'project.topic.added', { topicId: row.id }, request)
  return topicView(row)
}

export async function changeProjectTopic(
  session: AuthorizedSession,
  projectId: string,
  topicId: string,
  body: ProjectTopicUpdateBody,
  request?: Request,
): Promise<ProjectTopicView> {
  await requireWriter(session, projectId)
  const row = await updateTopic(session.organizationId, projectId, topicId, {
    ...(body.name !== undefined ? { name: body.name } : {}),
    ...(body.definition !== undefined ? { definition: body.definition } : {}),
    ...(body.tags !== undefined ? { tags: topicTags(body.tags) } : {}),
  })
  if (row === 'name-taken') throw nameTaken()
  if (!row) throw topicGone()
  await audit(session, projectId, 'project.topic.changed', { topicId }, request)
  return topicView(row)
}

export async function removeProjectTopic(session: AuthorizedSession, projectId: string, topicId: string, request?: Request): Promise<void> {
  await requireWriter(session, projectId)
  if (await topicHasAgreedState({ organizationId: session.organizationId, projectId, topicId })) {
    throw new ConflictError('The topic holds an agreed state; merge it or revoke the agreed state first', { reason: 'topic-has-agreed-state' })
  }
  if (!(await deleteTopic(session.organizationId, projectId, topicId))) throw topicGone()
  await audit(session, projectId, 'project.topic.deleted', { topicId }, request)
}

export async function mergeProjectTopic(
  session: AuthorizedSession,
  projectId: string,
  topicId: string,
  body: ProjectTopicMergeBody,
  request?: Request,
): Promise<ProjectTopicView> {
  await requireWriter(session, projectId)
  if (body.into === topicId) throw new BadRequestError('A topic cannot be merged into itself', { reason: 'merge-into-itself' })
  const merged = await mergeTopics(session.organizationId, projectId, topicId, body.into)
  if (!merged) throw topicGone()
  await audit(session, projectId, 'project.topic.merged', { topicId, intoTopicId: body.into }, request)
  return topicView(merged)
}

export async function splitProjectTopic(
  session: AuthorizedSession,
  projectId: string,
  topicId: string,
  body: ProjectTopicSplitBody,
  request?: Request,
): Promise<ProjectTopicView> {
  await requireWriter(session, projectId)
  const result = await splitTopic(
    session.organizationId,
    projectId,
    session.userId,
    topicId,
    { name: body.name, definition: body.definition ?? null, tags: topicTags(body.tags) },
    { threadIds: body.threadIds, entryIds: body.entryIds },
  )
  if (result === 'name-taken') throw nameTaken()
  if (result === 'links-missing') {
    throw new ConflictError('A mail thread or mail to move is not under this topic', { reason: 'topic-links-missing' })
  }
  if (!result) throw topicGone()
  await audit(
    session,
    projectId,
    'project.topic.split',
    { topicId, newTopicId: result.id, threads: body.threadIds.length, mails: body.entryIds.length },
    request,
  )
  return topicView(result)
}

async function requireVisibleThread(session: AuthorizedSession, projectId: string, threadId: string): Promise<void> {
  const hidden = await getHiddenFolderIds(session, projectId)
  if (!(await findVisibleThread(projectId, threadId, hidden))) throw new NotFoundError('Mail thread not found')
}

async function linkTarget(session: AuthorizedSession, projectId: string, topicId: string): Promise<LinkTarget> {
  await requireWriter(session, projectId)
  await requireTopic(session, projectId, topicId)
  return { organizationId: session.organizationId, projectId, topicId }
}

async function entryThread(session: AuthorizedSession, projectId: string, entryId: string): Promise<string> {
  const threadId = await findEntryThread(session.organizationId, projectId, entryId)
  if (!threadId) throw new NotFoundError('Mail not found')
  await requireVisibleThread(session, projectId, threadId)
  return threadId
}

export async function linkTopicThread(session: AuthorizedSession, projectId: string, topicId: string, threadId: string, request?: Request): Promise<void> {
  const target = await linkTarget(session, projectId, topicId)
  await requireVisibleThread(session, projectId, threadId)
  await linkThread(target, threadId, session.userId)
  await audit(session, projectId, 'project.topic.thread_linked', { topicId, threadId }, request)
}

export async function unlinkTopicThread(session: AuthorizedSession, projectId: string, topicId: string, threadId: string, request?: Request): Promise<void> {
  const target = await linkTarget(session, projectId, topicId)
  await requireVisibleThread(session, projectId, threadId)
  if (!(await unlinkThread(target, threadId))) throw new NotFoundError('The mail thread is not under this topic')
  await audit(session, projectId, 'project.topic.thread_unlinked', { topicId, threadId }, request)
}

export async function linkTopicEntry(session: AuthorizedSession, projectId: string, topicId: string, entryId: string, request?: Request): Promise<void> {
  const target = await linkTarget(session, projectId, topicId)
  const threadId = await entryThread(session, projectId, entryId)
  await linkEntry(target, entryId, session.userId)
  await audit(session, projectId, 'project.topic.mail_linked', { topicId, threadId, entryId }, request)
}

export async function unlinkTopicEntry(session: AuthorizedSession, projectId: string, topicId: string, entryId: string, request?: Request): Promise<void> {
  const target = await linkTarget(session, projectId, topicId)
  const threadId = await entryThread(session, projectId, entryId)
  if (!(await unlinkEntry(target, entryId))) throw new NotFoundError('The mail is not under this topic by itself')
  await audit(session, projectId, 'project.topic.mail_unlinked', { topicId, threadId, entryId }, request)
}

type PartyBook = Awaited<ReturnType<typeof loadPartyBook>>
type MailFields = Omit<TopicMailRow, 'viaThread'>

export function mailParts(row: MailFields, book: PartyBook): Omit<TopicMailView, 'via'> {
  const writer = row.authorAddress ?? row.senderAddress
  const resolved = partyOfSender(lendsParty(row.senderTrust) ? writer : null, book)
  return {
    entryId: row.entryId,
    threadId: row.threadId,
    documentId: row.documentId,
    threadName: row.threadName,
    heading: row.heading,
    sender: row.authorName ?? row.senderName ?? writer,
    party: resolved.kind === 'party' ? partyLabelView(resolved.party) : null,
    sentAt: row.sentAt.toISOString(),
  }
}

const mailView = (row: TopicMailRow, book: PartyBook): TopicMailView => ({ ...mailParts(row, book), via: row.viaThread ? 'thread' : 'mail' })

export async function mayRevokeAgreed(session: AuthorizedSession, projectId: string): Promise<boolean> {
  return requireProjectAccess(session, projectId, 'project:manage').then(
    () => true,
    () => false,
  )
}

export async function getProjectTopic(session: AuthorizedSession, projectId: string, topicId: string): Promise<ProjectTopicPageView> {
  await requireReader(session, projectId)
  const scope = { organizationId: session.organizationId, projectId, topicId }
  const [topic, hidden, canEdit, canRevokeAgreed, book] = await Promise.all([
    requireTopic(session, projectId, topicId),
    getHiddenFolderIds(session, projectId),
    mayEditTopics(session, projectId),
    mayRevokeAgreed(session, projectId),
    loadPartyBook(session.organizationId, projectId),
  ])
  const [rows, agreed] = await Promise.all([
    findTopicMails(session.organizationId, projectId, hidden, topicId, TOPIC_MAILS_LIMIT + 1),
    listAgreements(scope, hidden, TOPIC_AGREEMENTS_LIMIT),
  ])
  const names = agreed.length ? await loadOrganizationDirectory(session.organizationId) : new Map<string, { name: string | null }>()
  const agreements = agreementsView(
    agreed.map(({ agreement, ...mail }) => ({ agreement, mail: mailParts(mail, book) })),
    (userId) => names.get(userId)?.name ?? null,
    canRevokeAgreed,
  )
  const page = rows.slice(0, TOPIC_MAILS_LIMIT).reverse()
  return {
    topic: topicView(topic),
    mails: page.map((row) => mailView(row, book)),
    truncated: rows.length > TOPIC_MAILS_LIMIT,
    canEdit,
    agreements,
  }
}
