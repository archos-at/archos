import 'server-only'
import { and, eq } from 'drizzle-orm'
import { isFolderOpenToProject } from '@/lib/authz/folder-access'
import { getDb } from '@/lib/db'
import type { DbExecutor } from '@/lib/db/executor'
import { documents } from '@/lib/db/schema/documents'
import { projectDecisionSources } from '@/lib/db/schema/project-decisions'
import { withTenant } from '@/lib/db/tenant-context'
import { documentVisibleTo, SCREENED_ONLY } from '@/lib/documents/visibility'

/** Asked right before a document goes: afterwards nothing says any more who could open it. */
export async function wasOpenToProject(organizationId: string, documentId: string): Promise<boolean> {
  const [document] = await withTenant({ organizationId }, () =>
    getDb()
      .select({ projectId: documents.projectId, folderId: documents.folderId })
      .from(documents)
      .where(and(eq(documents.organizationId, organizationId), eq(documents.id, documentId), eq(documents.scope, 'project'), documentVisibleTo(SCREENED_ONLY)))
      .limit(1)
  )
  if (!document?.projectId) return false
  return isFolderOpenToProject(organizationId, document.projectId, document.folderId)
}

/** The decisions that point to it keep its name and words for everybody in the project. */
export async function keepWordsForProject(organizationId: string, documentId: string, db: DbExecutor): Promise<void> {
  await db
    .update(projectDecisionSources)
    .set({ openToProject: true })
    .where(and(eq(projectDecisionSources.organizationId, organizationId), eq(projectDecisionSources.documentId, documentId)))
}
