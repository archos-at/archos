import 'server-only'
import { and, desc, eq, isNull, or, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { withTenant } from '@/lib/db/tenant-context'
import { documents } from '@/lib/db/schema/documents'
import { mailThreadEntries, mailThreads } from '@/lib/db/schema/mail-thread'
import type { MailThreadMaskedSpan } from '@/lib/mail-thread/mail-thread-vocabulary'
import { projectFolders } from '@/lib/db/schema/project-folders'
import { mailEntryTopics, mailThreadTopics, topicAgreements, type TopicAgreementRow } from '@/lib/db/schema/project-topics'
import type { SenderTrust } from '@/lib/mail-thread/mail-threading'
import { documentDisplayName } from '@/lib/documents/display-name'
import { visibleThreads } from '@/lib/mail-thread/repository'

export interface AgreementScope {
  organizationId: string
  projectId: string
  topicId: string
}

export interface AgreementMailRow {
  entryId: string
  threadId: string
  documentId: string
  threadName: string
  heading: string
  senderName: string | null
  senderAddress: string | null
  authorName: string | null
  authorAddress: string | null
  senderTrust: SenderTrust
  sentAt: Date
  ownText: string
  maskedSpans: MailThreadMaskedSpan[] | null
}

export interface AgreementListRow extends Omit<AgreementMailRow, 'ownText' | 'maskedSpans'> {
  agreement: TopicAgreementRow
}

const underTopic = (topicId: string) =>
  or(
    sql<boolean>`EXISTS (SELECT 1 FROM ${mailThreadTopics} WHERE ${mailThreadTopics.threadId} = ${mailThreadEntries.threadId} AND ${mailThreadTopics.topicId} = ${topicId})`,
    sql<boolean>`EXISTS (SELECT 1 FROM ${mailEntryTopics} WHERE ${mailEntryTopics.entryId} = ${mailThreadEntries.id} AND ${mailEntryTopics.topicId} = ${topicId})`,
  )

const mailColumns = {
  entryId: mailThreadEntries.id,
  threadId: mailThreads.id,
  documentId: documents.id,
  filename: documents.filename,
  displayName: documents.displayName,
  heading: mailThreadEntries.heading,
  senderName: mailThreadEntries.senderName,
  senderAddress: mailThreadEntries.senderAddress,
  authorName: mailThreadEntries.authorName,
  authorAddress: mailThreadEntries.authorAddress,
  senderTrust: mailThreadEntries.senderTrust,
  sentAt: mailThreadEntries.sentAt,
}

const mailOf = <T extends { filename: string; displayName: string | null; sentAt: Date | string }>({ filename, displayName, ...row }: T) => ({
  ...row,
  threadName: documentDisplayName({ filename, displayName }),
  sentAt: new Date(row.sentAt),
})

/** The mail, when it is under the topic (through its thread or by itself) and its thread is visible to the reader. */
export async function findTopicMail(scope: AgreementScope, hiddenFolders: readonly string[], entryId: string): Promise<AgreementMailRow | null> {
  const [row] = await withTenant({ organizationId: scope.organizationId }, () =>
    getDb()
      .select({ ...mailColumns, ownText: mailThreadEntries.ownText, maskedSpans: mailThreadEntries.maskedSpans })
      .from(mailThreadEntries)
      .innerJoin(mailThreads, eq(mailThreads.id, mailThreadEntries.threadId))
      .innerJoin(documents, and(eq(documents.id, mailThreads.documentId), eq(documents.projectId, mailThreads.projectId)))
      .leftJoin(projectFolders, eq(projectFolders.id, documents.folderId))
      .where(
        and(
          eq(mailThreadEntries.projectId, scope.projectId),
          eq(mailThreadEntries.id, entryId),
          visibleThreads(scope.projectId, hiddenFolders),
          underTopic(scope.topicId),
        ),
      )
      .limit(1),
  )
  return row ? mailOf(row) : null
}

export async function insertAgreement(scope: AgreementScope, entryId: string, quote: string, userId: string, confirm: boolean): Promise<TopicAgreementRow> {
  const now = new Date()
  const [row] = await withTenant({ organizationId: scope.organizationId }, () =>
    getDb()
      .insert(topicAgreements)
      .values({
        ...scope,
        entryId,
        quote,
        markedBy: userId,
        markedAt: now,
        ...(confirm ? { confirmedBy: userId, confirmedAt: now } : {}),
      })
      .returning(),
  )
  if (!row) throw new Error('The agreement was not stored')
  return row
}

const ofScope = (scope: AgreementScope) =>
  and(
    eq(topicAgreements.organizationId, scope.organizationId),
    eq(topicAgreements.projectId, scope.projectId),
    eq(topicAgreements.topicId, scope.topicId),
  )

export async function listAgreements(scope: AgreementScope, hiddenFolders: readonly string[], limit: number): Promise<AgreementListRow[]> {
  const rows = await withTenant({ organizationId: scope.organizationId }, () =>
    getDb()
      .select({ ...mailColumns, agreement: topicAgreements })
      .from(topicAgreements)
      .innerJoin(mailThreadEntries, eq(mailThreadEntries.id, topicAgreements.entryId))
      .innerJoin(mailThreads, eq(mailThreads.id, mailThreadEntries.threadId))
      .innerJoin(documents, and(eq(documents.id, mailThreads.documentId), eq(documents.projectId, mailThreads.projectId)))
      .leftJoin(projectFolders, eq(projectFolders.id, documents.folderId))
      .where(and(ofScope(scope), visibleThreads(scope.projectId, hiddenFolders)))
      .orderBy(desc(mailThreadEntries.sentAt), desc(topicAgreements.markedAt), desc(topicAgreements.id))
      .limit(limit),
  )
  return rows.map(mailOf)
}

export async function findAgreement(scope: AgreementScope, agreementId: string): Promise<TopicAgreementRow | null> {
  const [row] = await withTenant({ organizationId: scope.organizationId }, () =>
    getDb()
      .select()
      .from(topicAgreements)
      .where(and(ofScope(scope), eq(topicAgreements.id, agreementId)))
      .limit(1),
  )
  return row ?? null
}

/** Confirms a proposal; null when it is gone, already confirmed or revoked. */
export async function confirmAgreement(scope: AgreementScope, agreementId: string, userId: string): Promise<TopicAgreementRow | null> {
  const [row] = await withTenant({ organizationId: scope.organizationId }, () =>
    getDb()
      .update(topicAgreements)
      .set({ confirmedBy: userId, confirmedAt: new Date() })
      .where(and(ofScope(scope), eq(topicAgreements.id, agreementId), isNull(topicAgreements.confirmedAt), isNull(topicAgreements.revokedAt)))
      .returning(),
  )
  return row ?? null
}

/** Revokes an agreement that stands; a confirmed one only when `mayRevokeConfirmed`. Null when nothing changed. */
export async function revokeAgreement(
  scope: AgreementScope,
  agreementId: string,
  userId: string,
  reason: string | null,
  mayRevokeConfirmed: boolean,
): Promise<TopicAgreementRow | null> {
  const [row] = await withTenant({ organizationId: scope.organizationId }, () =>
    getDb()
      .update(topicAgreements)
      .set({ revokedBy: userId, revokedAt: new Date(), revokeReason: reason })
      .where(
        and(
          ofScope(scope),
          eq(topicAgreements.id, agreementId),
          isNull(topicAgreements.revokedAt),
          mayRevokeConfirmed ? undefined : isNull(topicAgreements.confirmedAt),
        ),
      )
      .returning(),
  )
  return row ?? null
}

export async function topicHasAgreedState(scope: AgreementScope): Promise<boolean> {
  const [row] = await withTenant({ organizationId: scope.organizationId }, () =>
    getDb()
      .select({ id: topicAgreements.id })
      .from(topicAgreements)
      .where(and(ofScope(scope), sql`${topicAgreements.confirmedAt} IS NOT NULL`, isNull(topicAgreements.revokedAt)))
      .limit(1),
  )
  return Boolean(row)
}
