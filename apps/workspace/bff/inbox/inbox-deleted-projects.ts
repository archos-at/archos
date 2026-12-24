import 'server-only'
import { and, eq, exists, isNotNull, isNull, or, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import type { DbExecutor, DbTransaction } from '@/lib/db/executor'
import { documents } from '@/lib/db/schema/documents'
import { inboxItems } from '@/lib/db/schema/inbox'
import { projects } from '@/lib/db/schema/projects'

const aboutTheProjectOrItsDocuments = () =>
  and(
    eq(inboxItems.organizationId, projects.organizationId),
    or(
      and(eq(inboxItems.resourceType, 'project'), sql`${inboxItems.resourceId} = ${projects.id}::text`),
      and(
        eq(inboxItems.resourceType, 'document'),
        exists(
          getDb()
            .select({ one: sql`1` })
            .from(documents)
            .where(and(sql`${documents.id}::text = ${inboxItems.resourceId}`, eq(documents.projectId, projects.id)))
        )
      )
    )
  )

const endedByTheDeletion = () => sql`${inboxItems.inertAt} = ${projects.deletedAt}`

export async function endItemsOfDeletedProjects(projectId?: string, db: DbExecutor = getDb()): Promise<string[]> {
  const rows = await db
    .update(inboxItems)
    .set({ inertAt: sql`${projects.deletedAt}` })
    .from(projects)
    .where(
      and(
        isNotNull(projects.deletedAt),
        projectId ? eq(projects.id, projectId) : undefined,
        isNull(inboxItems.inertAt),
        isNull(inboxItems.resolvedAt),
        isNull(inboxItems.archivedAt),
        aboutTheProjectOrItsDocuments()
      )
    )
    .returning({ recipientUserId: inboxItems.recipientUserId })
  return rows.map((row) => row.recipientUserId)
}

export async function returnItemsOfDeletedProject(projectId: string, tx: DbTransaction): Promise<string[]> {
  const rows = await tx
    .update(inboxItems)
    .set({ inertAt: null })
    .from(projects)
    .where(and(eq(projects.id, projectId), endedByTheDeletion(), aboutTheProjectOrItsDocuments()))
    .returning({ recipientUserId: inboxItems.recipientUserId })
  return rows.map((row) => row.recipientUserId)
}
