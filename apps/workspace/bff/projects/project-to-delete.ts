import 'server-only'
import { BadRequestError, NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { requireProjectAccess } from '@/lib/authz/projects'
import type { Project } from '@/lib/db/schema/projects'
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
