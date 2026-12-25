import 'server-only'
import { and, asc, desc, eq, inArray, or, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { isUniqueViolation } from '@/lib/db/errors'
import type { SenderTrust } from '@/lib/inbound-mail/inbound-mail-vocabulary'
import { withTenant } from '@/lib/db/tenant-context'
import { documents } from '@/lib/db/schema/documents'
import { mailThreadEntries, mailThreads } from '@/lib/db/schema/mail-thread'
import { projectFolders } from '@/lib/db/schema/project-folders'
import { mailEntryTopics, mailThreadTopics, projectTopics, topicAgreements, type ProjectTopicRow } from '@/lib/db/schema/project-topics'
import { documentDisplayName } from '@/lib/documents/display-name'
import { visibleThreads } from '@/lib/mail-thread/repository'
import { PROJECT_TOPICS_LIMIT, topicTags } from './topic-vocabulary'

export interface TopicValues {
  name: string
  definition: string | null
  tags: string[]
}

const ofProject = (organizationId: string, projectId: string) =>
  and(eq(projectTopics.organizationId, organizationId), eq(projectTopics.projectId, projectId))

export async function loadTopics(organizationId: string, projectId: string): Promise<ProjectTopicRow[]> {
  return withTenant({ organizationId }, () =>
    getDb()
      .select()
      .from(projectTopics)
      .where(ofProject(organizationId, projectId))
      .orderBy(asc(sql`lower(${projectTopics.name})`), asc(projectTopics.id))
      .limit(PROJECT_TOPICS_LIMIT),
  )
}

export async function findTopic(organizationId: string, projectId: string, topicId: string): Promise<ProjectTopicRow | null> {
  const [row] = await withTenant({ organizationId }, () =>
    getDb()
      .select()
      .from(projectTopics)
      .where(and(ofProject(organizationId, projectId), eq(projectTopics.id, topicId)))
      .limit(1),
  )
  return row ?? null
}

export async function insertTopic(organizationId: string, projectId: string, userId: string, values: TopicValues): Promise<ProjectTopicRow | null> {
  const [row] = await withTenant({ organizationId }, () =>
    getDb()
      .insert(projectTopics)
      .values({ organizationId, projectId, createdBy: userId, ...values })
      .onConflictDoNothing()
      .returning(),
  )
  return row ?? null
}

export async function updateTopic(
  organizationId: string,
  projectId: string,
  topicId: string,
  values: Partial<TopicValues>,
): Promise<ProjectTopicRow | null | 'name-taken'> {
  try {
    const [row] = await withTenant({ organizationId }, () =>
      getDb()
        .update(projectTopics)
        .set({ ...values, updatedAt: new Date() })
        .where(and(ofProject(organizationId, projectId), eq(projectTopics.id, topicId)))
        .returning(),
    )
    return row ?? null
  } catch (error) {
    if (isUniqueViolation(error)) return 'name-taken'
    throw error
  }
}

/** Deletes a topic unless it holds a confirmed, unrevoked agreement; its agreements are locked first, so a confirm in flight is seen. */
export async function deleteTopic(organizationId: string, projectId: string, topicId: string): Promise<'deleted' | 'agreed' | null> {
  return withTenant({ organizationId }, () =>
    getDb().transaction(async (tx) => {
      const [topic] = await tx
        .select({ id: projectTopics.id })
        .from(projectTopics)
        .where(and(ofProject(organizationId, projectId), eq(projectTopics.id, topicId)))
        .for('update')
      if (!topic) return null
      const agreements = await tx
        .select({ confirmedAt: topicAgreements.confirmedAt, revokedAt: topicAgreements.revokedAt })
        .from(topicAgreements)
        .where(eq(topicAgreements.topicId, topicId))
        .for('update')
      if (agreements.some((row) => row.confirmedAt && !row.revokedAt)) return 'agreed'
      await tx.delete(projectTopics).where(eq(projectTopics.id, topicId))
      return 'deleted'
    }),
  )
}

export interface LinkTarget {
  organizationId: string
  projectId: string
  topicId: string
}

export async function linkThread(target: LinkTarget, threadId: string, userId: string): Promise<void> {
  await withTenant({ organizationId: target.organizationId }, () =>
    getDb()
      .insert(mailThreadTopics)
      .values({ ...target, threadId, createdBy: userId })
      .onConflictDoNothing(),
  )
}

export async function unlinkThread(target: LinkTarget, threadId: string): Promise<boolean> {
  const rows = await withTenant({ organizationId: target.organizationId }, () =>
    getDb()
      .delete(mailThreadTopics)
      .where(
        and(
          eq(mailThreadTopics.organizationId, target.organizationId),
          eq(mailThreadTopics.projectId, target.projectId),
          eq(mailThreadTopics.topicId, target.topicId),
          eq(mailThreadTopics.threadId, threadId),
        ),
      )
      .returning({ id: mailThreadTopics.id }),
  )
  return rows.length > 0
}

export async function linkEntry(target: LinkTarget, entryId: string, userId: string): Promise<void> {
  await withTenant({ organizationId: target.organizationId }, () =>
    getDb()
      .insert(mailEntryTopics)
      .values({ ...target, entryId, createdBy: userId })
      .onConflictDoNothing(),
  )
}

export async function unlinkEntry(target: LinkTarget, entryId: string): Promise<boolean> {
  const rows = await withTenant({ organizationId: target.organizationId }, () =>
    getDb()
      .delete(mailEntryTopics)
      .where(
        and(
          eq(mailEntryTopics.organizationId, target.organizationId),
          eq(mailEntryTopics.projectId, target.projectId),
          eq(mailEntryTopics.topicId, target.topicId),
          eq(mailEntryTopics.entryId, entryId),
        ),
      )
      .returning({ id: mailEntryTopics.id }),
  )
  return rows.length > 0
}

export async function findEntryThread(organizationId: string, projectId: string, entryId: string): Promise<string | null> {
  const [row] = await withTenant({ organizationId }, () =>
    getDb()
      .select({ threadId: mailThreadEntries.threadId })
      .from(mailThreadEntries)
      .where(
        and(
          eq(mailThreadEntries.organizationId, organizationId),
          eq(mailThreadEntries.projectId, projectId),
          eq(mailThreadEntries.id, entryId),
        ),
      )
      .limit(1),
  )
  return row?.threadId ?? null
}

export interface ThreadTopicLinks {
  thread: ProjectTopicRow[]
  entries: Map<string, ProjectTopicRow[]>
}

export async function findThreadTopicLinks(organizationId: string, threadId: string, entryIds: readonly string[]): Promise<ThreadTopicLinks> {
  const db = getDb()
  return withTenant({ organizationId }, async () => {
    const [thread, entries] = await Promise.all([
      db
        .select({ topic: projectTopics })
        .from(mailThreadTopics)
        .innerJoin(projectTopics, eq(projectTopics.id, mailThreadTopics.topicId))
        .where(and(eq(mailThreadTopics.organizationId, organizationId), eq(mailThreadTopics.threadId, threadId)))
        .orderBy(asc(mailThreadTopics.createdAt), asc(mailThreadTopics.id)),
      entryIds.length === 0
        ? Promise.resolve([])
        : db
            .select({ entryId: mailEntryTopics.entryId, topic: projectTopics })
            .from(mailEntryTopics)
            .innerJoin(projectTopics, eq(projectTopics.id, mailEntryTopics.topicId))
            .where(and(eq(mailEntryTopics.organizationId, organizationId), inArray(mailEntryTopics.entryId, [...entryIds])))
            .orderBy(asc(mailEntryTopics.createdAt), asc(mailEntryTopics.id)),
    ])
    const byEntry = new Map<string, ProjectTopicRow[]>()
    for (const row of entries) byEntry.set(row.entryId, [...(byEntry.get(row.entryId) ?? []), row.topic])
    return { thread: thread.map((row) => row.topic), entries: byEntry }
  })
}

export interface TopicMailRow {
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
  viaThread: boolean
}

export async function findTopicMails(
  organizationId: string,
  projectId: string,
  hiddenFolders: readonly string[],
  topicId: string,
  limit: number,
): Promise<TopicMailRow[]> {
  const viaThread = sql<boolean>`EXISTS (SELECT 1 FROM ${mailThreadTopics} WHERE ${mailThreadTopics.threadId} = ${mailThreadEntries.threadId} AND ${mailThreadTopics.topicId} = ${topicId})`
  const viaEntry = sql<boolean>`EXISTS (SELECT 1 FROM ${mailEntryTopics} WHERE ${mailEntryTopics.entryId} = ${mailThreadEntries.id} AND ${mailEntryTopics.topicId} = ${topicId})`
  const rows = await withTenant({ organizationId }, () =>
    getDb()
      .select({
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
        viaThread,
      })
      .from(mailThreadEntries)
      .innerJoin(mailThreads, eq(mailThreads.id, mailThreadEntries.threadId))
      .innerJoin(documents, and(eq(documents.id, mailThreads.documentId), eq(documents.projectId, mailThreads.projectId)))
      .leftJoin(projectFolders, eq(projectFolders.id, documents.folderId))
      .where(and(eq(mailThreadEntries.projectId, projectId), visibleThreads(projectId, hiddenFolders), or(viaThread, viaEntry)))
      .orderBy(desc(mailThreadEntries.sentAt), desc(mailThreadEntries.id))
      .limit(limit),
  )
  return rows.map(({ filename, displayName, ...row }) => ({
    ...row,
    threadName: documentDisplayName({ filename, displayName }),
    sentAt: new Date(row.sentAt),
    viaThread: Boolean(row.viaThread),
  }))
}

class Refused extends Error {
  constructor(readonly reason: 'name-taken' | 'links-missing') {
    super(reason)
  }
}

/** Moves every link and agreement of `sourceId` onto `targetId`, adds its tags, and deletes it; null when either topic is gone. */
export async function mergeTopics(organizationId: string, projectId: string, sourceId: string, targetId: string): Promise<ProjectTopicRow | null> {
  return withTenant({ organizationId }, () =>
    getDb().transaction(async (tx) => {
      const pair = await tx
        .select()
        .from(projectTopics)
        .where(and(ofProject(organizationId, projectId), inArray(projectTopics.id, [sourceId, targetId])))
        .for('update')
      const source = pair.find((topic) => topic.id === sourceId)
      const target = pair.find((topic) => topic.id === targetId)
      if (!source || !target) return null
      await tx.execute(sql`
        INSERT INTO ${mailThreadTopics} (organization_id, project_id, topic_id, thread_id, created_by, created_at)
        SELECT organization_id, project_id, ${targetId}, thread_id, created_by, created_at
        FROM ${mailThreadTopics} WHERE topic_id = ${sourceId}
        ON CONFLICT DO NOTHING`)
      await tx.execute(sql`
        INSERT INTO ${mailEntryTopics} (organization_id, project_id, topic_id, entry_id, created_by, created_at)
        SELECT organization_id, project_id, ${targetId}, entry_id, created_by, created_at
        FROM ${mailEntryTopics} WHERE topic_id = ${sourceId}
        ON CONFLICT DO NOTHING`)
      await tx.update(topicAgreements).set({ topicId: targetId }).where(eq(topicAgreements.topicId, sourceId))
      await tx.delete(projectTopics).where(eq(projectTopics.id, sourceId))
      const [merged] = await tx
        .update(projectTopics)
        .set({ tags: topicTags([...target.tags, ...source.tags]), updatedAt: new Date() })
        .where(eq(projectTopics.id, targetId))
        .returning()
      return merged ?? null
    }),
  )
}

export type SplitResult = ProjectTopicRow | null | 'name-taken' | 'links-missing'

/** Makes a new topic and moves the named thread and mail links of `sourceId` onto it, with the agreements quoting those mails; null when the source is gone. */
export async function splitTopic(
  organizationId: string,
  projectId: string,
  userId: string,
  sourceId: string,
  values: TopicValues,
  moving: { threadIds: readonly string[]; entryIds: readonly string[] },
): Promise<SplitResult> {
  try {
    return await withTenant({ organizationId }, () =>
      getDb().transaction(async (tx): Promise<SplitResult> => {
        const [source] = await tx
          .select({ id: projectTopics.id })
          .from(projectTopics)
          .where(and(ofProject(organizationId, projectId), eq(projectTopics.id, sourceId)))
          .for('update')
        if (!source) return null
        const [created] = await tx
          .insert(projectTopics)
          .values({ organizationId, projectId, createdBy: userId, ...values })
          .onConflictDoNothing()
          .returning()
        if (!created) throw new Refused('name-taken')
        const threads = moving.threadIds.length
          ? await tx
              .update(mailThreadTopics)
              .set({ topicId: created.id })
              .where(and(eq(mailThreadTopics.topicId, sourceId), inArray(mailThreadTopics.threadId, [...moving.threadIds])))
              .returning({ id: mailThreadTopics.id })
          : []
        const entries = moving.entryIds.length
          ? await tx
              .update(mailEntryTopics)
              .set({ topicId: created.id })
              .where(and(eq(mailEntryTopics.topicId, sourceId), inArray(mailEntryTopics.entryId, [...moving.entryIds])))
              .returning({ id: mailEntryTopics.id })
          : []
        if (threads.length !== new Set(moving.threadIds).size || entries.length !== new Set(moving.entryIds).size) {
          throw new Refused('links-missing')
        }
        const movedThreadEntries = tx.select({ id: mailThreadEntries.id }).from(mailThreadEntries).where(inArray(mailThreadEntries.threadId, [...moving.threadIds]))
        const quoting = [
          ...(moving.threadIds.length ? [inArray(topicAgreements.entryId, movedThreadEntries)] : []),
          ...(moving.entryIds.length ? [inArray(topicAgreements.entryId, [...moving.entryIds])] : []),
        ]
        await tx
          .update(topicAgreements)
          .set({ topicId: created.id })
          .where(and(eq(topicAgreements.topicId, sourceId), or(...quoting)))
        return created
      }),
    )
  } catch (error) {
    if (error instanceof Refused) return error.reason
    throw error
  }
}
