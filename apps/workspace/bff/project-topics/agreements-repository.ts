import 'server-only'
import { and, desc, eq, isNotNull, isNull, notInArray, or, sql } from 'drizzle-orm'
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
  folderId: string | null
  ownText: string
  maskedSpans: MailThreadMaskedSpan[] | null
}

export type AgreementLiveMail = Omit<AgreementMailRow, 'ownText' | 'maskedSpans' | 'folderId'>

export interface AgreementListRow {
  agreement: TopicAgreementRow
  mail: AgreementLiveMail | null
}

type NonNullableFields<T, K extends keyof T> = Omit<T, K> & { [P in K]: NonNullable<T[P]> }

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
      .select({ ...mailColumns, folderId: documents.folderId, ownText: mailThreadEntries.ownText, maskedSpans: mailThreadEntries.maskedSpans })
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

export async function insertAgreement(scope: AgreementScope, mail: AgreementMailRow, sender: string | null, quote: string, userId: string, confirm: boolean): Promise<TopicAgreementRow> {
  const now = new Date()
  const [row] = await withTenant({ organizationId: scope.organizationId }, () =>
    getDb()
      .insert(topicAgreements)
      .values({
        ...scope,
        entryId: mail.entryId,
        mailSentAt: mail.sentAt,
        mailHeading: mail.heading,
        mailSender: sender,
        mailFolderId: mail.folderId,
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

/** A removed mail's agreement is kept, and shown only when the folder its mail was in is not hidden from the reader. */
export async function listAgreements(scope: AgreementScope, hiddenFolders: readonly string[], limit: number): Promise<AgreementListRow[]> {
  const removedVisible = and(
    isNull(topicAgreements.entryId),
    hiddenFolders.length ? or(isNull(topicAgreements.mailFolderId), notInArray(topicAgreements.mailFolderId, [...hiddenFolders])) : undefined,
  )
  const rows = await withTenant({ organizationId: scope.organizationId }, () =>
    getDb()
      .select({ ...mailColumns, agreement: topicAgreements })
      .from(topicAgreements)
      .leftJoin(mailThreadEntries, eq(mailThreadEntries.id, topicAgreements.entryId))
      .leftJoin(mailThreads, eq(mailThreads.id, mailThreadEntries.threadId))
      .leftJoin(documents, and(eq(documents.id, mailThreads.documentId), eq(documents.projectId, mailThreads.projectId)))
      .leftJoin(projectFolders, eq(projectFolders.id, documents.folderId))
      .where(and(ofScope(scope), or(and(isNotNull(topicAgreements.entryId), visibleThreads(scope.projectId, hiddenFolders)), removedVisible)))
      .orderBy(desc(topicAgreements.mailSentAt), desc(topicAgreements.markedAt), desc(topicAgreements.id))
      .limit(limit),
  )
  type Joined = (typeof rows)[number]
  const live = (mail: Omit<Joined, 'agreement'>): mail is NonNullableFields<Omit<Joined, 'agreement'>, 'entryId' | 'threadId' | 'documentId' | 'filename' | 'heading' | 'senderTrust' | 'sentAt'> =>
    Boolean(mail.entryId && mail.threadId && mail.documentId && mail.filename !== null && mail.heading !== null && mail.senderTrust && mail.sentAt)
  return rows.map(({ agreement, ...mail }) => ({ agreement, mail: live(mail) ? mailOf(mail) : null }))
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
