import 'server-only'
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { getHiddenFolderIds } from '@/lib/authz/folder-access'
import type { TopicAgreementRow } from '@/lib/db/schema/project-topics'
import { masked } from '@/lib/mail-thread/render'
import type { TopicAgreementCreateBody, TopicAgreementRevokeBody, TopicMailTextView } from './project-topics-wire'
import {
  confirmAgreement,
  findAgreement,
  findTopicMail,
  insertAgreement,
  revokeAgreement,
  type AgreementMailRow,
  type AgreementScope,
} from './agreements-repository'
import { audit, mayRevokeAgreed, requireReader, requireTopic, requireWriter } from './service'
import { agreementQuote, quoteOccursIn } from './topic-vocabulary'

export interface AgreementChange {
  id: string
  status: 'proposed' | 'agreed' | 'revoked'
}

const changeOf = (row: TopicAgreementRow): AgreementChange => ({
  id: row.id,
  status: row.revokedAt ? 'revoked' : row.confirmedAt ? 'agreed' : 'proposed',
})

const entryOf = (row: TopicAgreementRow): { entryId: string } => ({ entryId: row.entryId ?? '' })

const readableText = (mail: AgreementMailRow): string => masked(mail.ownText, mail.maskedSpans)

async function topicMail(session: AuthorizedSession, scope: AgreementScope, entryId: string): Promise<AgreementMailRow> {
  const hidden = await getHiddenFolderIds(session, scope.projectId)
  const mail = await findTopicMail(scope, hidden, entryId)
  if (!mail) throw new NotFoundError('The mail is not under this topic')
  return mail
}

const scopeOf = (session: AuthorizedSession, projectId: string, topicId: string): AgreementScope => ({
  organizationId: session.organizationId,
  projectId,
  topicId,
})

export async function getTopicMailText(session: AuthorizedSession, projectId: string, topicId: string, entryId: string): Promise<TopicMailTextView> {
  await requireReader(session, projectId)
  await requireTopic(session, projectId, topicId)
  const mail = await topicMail(session, scopeOf(session, projectId, topicId), entryId)
  return { entryId: mail.entryId, heading: mail.heading, sentAt: mail.sentAt.toISOString(), text: readableText(mail) }
}

export async function markTopicAgreement(
  session: AuthorizedSession,
  projectId: string,
  topicId: string,
  body: TopicAgreementCreateBody,
  request?: Request,
): Promise<AgreementChange> {
  await requireWriter(session, projectId)
  await requireTopic(session, projectId, topicId)
  const scope = scopeOf(session, projectId, topicId)
  const mail = await topicMail(session, scope, body.entryId)
  if (!quoteOccursIn(readableText(mail), body.quote)) {
    throw new BadRequestError('The quote is not in the mail’s own text', { reason: 'quote-not-in-mail' })
  }
  const sender = mail.authorName ?? mail.senderName ?? mail.authorAddress ?? mail.senderAddress
  const row = await insertAgreement(scope, mail, sender, agreementQuote(body.quote), session.userId, body.confirm)
  await audit(session, projectId, 'project.topic.agreement_marked', { topicId, agreementId: row.id, entryId: mail.entryId, confirmed: body.confirm }, request)
  return changeOf(row)
}

async function standing(session: AuthorizedSession, scope: AgreementScope, agreementId: string): Promise<TopicAgreementRow> {
  await requireWriter(session, scope.projectId)
  const row = await findAgreement(scope, agreementId)
  if (!row) throw new NotFoundError('Agreement not found')
  if (row.revokedAt) throw new ConflictError('The agreement is revoked', { reason: 'agreement-revoked' })
  return row
}

export async function confirmTopicAgreement(
  session: AuthorizedSession,
  projectId: string,
  topicId: string,
  agreementId: string,
  request?: Request,
): Promise<AgreementChange> {
  const scope = scopeOf(session, projectId, topicId)
  const row = await standing(session, scope, agreementId)
  if (row.confirmedAt) throw new ConflictError('The agreement is confirmed already', { reason: 'agreement-confirmed' })
  const confirmed = await confirmAgreement(scope, agreementId, session.userId)
  if (!confirmed) throw new ConflictError('The agreement changed meanwhile', { reason: 'agreement-changed' })
  await audit(session, projectId, 'project.topic.agreement_confirmed', { topicId, agreementId, ...entryOf(confirmed) }, request)
  return changeOf(confirmed)
}

export async function revokeTopicAgreement(
  session: AuthorizedSession,
  projectId: string,
  topicId: string,
  agreementId: string,
  body: TopicAgreementRevokeBody,
  request?: Request,
): Promise<AgreementChange> {
  const scope = scopeOf(session, projectId, topicId)
  const row = await standing(session, scope, agreementId)
  const lead = await mayRevokeAgreed(session, projectId)
  if (row.confirmedAt && !lead) {
    throw new ForbiddenError('Only the project lead revokes an agreed state', { reason: 'agreement-revoke-lead-only' })
  }
  const revoked = await revokeAgreement(scope, agreementId, session.userId, body.reason, lead)
  if (!revoked) throw new ConflictError('The agreement changed meanwhile', { reason: 'agreement-changed' })
  const wasAgreed = revoked.confirmedAt !== null
  await audit(session, projectId, 'project.topic.agreement_revoked', { topicId, agreementId, ...entryOf(revoked), wasAgreed }, request)
  return changeOf(revoked)
}
