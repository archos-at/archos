import 'server-only'
import { and, eq } from 'drizzle-orm'
import { BadRequestError, ConflictError, NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { requireProjectAccess } from '@/lib/authz/projects'
import { listConversationIdsForProject } from '@/lib/conversations/repository'
import { getDb } from '@/lib/db'
import { documents } from '@/lib/db/schema/documents'
import type { Project } from '@/lib/db/schema/projects'
import { withSystemReaderInsteadOfPerson } from '@/lib/db/tenant-context'
import { findProjectInOrg } from './repository'

export async function projectToDelete(session: AuthorizedSession, projectId: string, confirmName: string): Promise<Project> {
  await requireProjectAccess(session, projectId, 'project:manage', { evenWhenClosed: true })
  const project = await findProjectInOrg(projectId, session.organizationId)
  if (!project) throw new NotFoundError()
  if (confirmName !== project.name) {
    throw new BadRequestError(
      `The project is called ${JSON.stringify(project.name)}, not ${JSON.stringify(confirmName)}, so it was not deleted. ` +
        'Check that it is the project you mean; `confirmName` is its exact name.',
      { reason: 'project-name-mismatch', field: 'confirmName' }
    )
  }
  return project
}

/** Counts what the person may not see as well: somebody else's private chat keeps a project too. */
export async function requireEmptyProject(session: AuthorizedSession, projectId: string): Promise<void> {
  await requireProjectAccess(session, projectId, 'project:manage', { evenWhenClosed: true })
  const { organizationId } = session
  const holdsSomething = await withSystemReaderInsteadOfPerson(organizationId, 'collaboration-cleanup', async () => {
    const [chat] = await listConversationIdsForProject(projectId, organizationId, 1)
    if (chat) return true
    const [document] = await getDb().select({ id: documents.id }).from(documents).where(and(eq(documents.organizationId, organizationId), eq(documents.projectId, projectId))).limit(1)
    return document !== undefined
  })
  if (holdsSomething) throw new ConflictError('The project holds a document or a chat by now, so it was not deleted.', { reason: 'project-not-empty' })
}
