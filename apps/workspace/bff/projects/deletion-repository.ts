import 'server-only'
import { and, eq, inArray, isNull } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { DELETION_LIFECYCLE, deletionQueue } from '@/lib/db/schema/deletion-queue'
import { projects, type Project } from '@/lib/db/schema/projects'
import { withTenant } from '@/lib/db/tenant-context'
import { publishToUsers } from '@/lib/events/bus'
import { endItemsOfDeletedProjects, returnItemsOfDeletedProject } from '@/lib/inbox/inbox-deleted-projects'
import { announceProject } from './repository'

const INBOX_CHANGED = { kind: 'inbox.changed', pending: -1 } as const

export async function softDeleteProjectAndEnqueue(
  project: Pick<Project, 'id' | 'name' | 'organizationId' | 'collectionName'>,
  requestedBy: string,
  purgeAfter: Date
): Promise<void> {
  const db = getDb()
  const now = new Date()
  const told = await withTenant({ organizationId: project.organizationId }, () =>
    db.transaction(async (tx) => {
      await tx.update(projects).set({ deletedAt: now }).where(eq(projects.id, project.id))
      await tx
        .insert(deletionQueue)
        .values({
          entityType: 'project',
          entityId: project.id,
          displayName: project.name,
          organizationId: project.organizationId,
          requestedBy,
          purgeAfter,
          payload: { collectionName: project.collectionName },
        })
        .onConflictDoNothing()
      return endItemsOfDeletedProjects(project.id, tx)
    })
  )
  announceProject(project.organizationId, project.id, { listed: true })
  await publishToUsers(told, INBOX_CHANGED)
}

export async function restoreProjectIfPending(
  projectId: string,
  organizationId: string
): Promise<boolean> {
  const db = getDb()
  const told = await withTenant({ organizationId }, () =>
    db.transaction(async (tx) => {
      const [entry] = await tx
        .update(deletionQueue)
        .set({ status: 'restored' })
        .where(
          and(
            eq(deletionQueue.entityType, 'project'),
            eq(deletionQueue.entityId, projectId),
            eq(deletionQueue.organizationId, organizationId),
            inArray(deletionQueue.status, DELETION_LIFECYCLE.sourcesOf('restore')),
            isNull(deletionQueue.claimedAt)
          )
        )
        .returning()

      if (!entry) return null

      const recipients = await returnItemsOfDeletedProject(projectId, tx)
      await tx
        .update(projects)
        .set({ deletedAt: null })
        .where(and(eq(projects.id, projectId), eq(projects.organizationId, organizationId)))
      return recipients
    })
  )
  if (!told) return false
  announceProject(organizationId, projectId, { listed: true })
  await publishToUsers(told, INBOX_CHANGED)
  return true
}
