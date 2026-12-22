import 'server-only'
import { countProjectAnnotations } from '@/lib/annotations/project-repository'
import type { AuthorizedSession } from '@/lib/auth/types'
import { requireProjectAccess } from '@/lib/authz/projects'
import { lastProjectActivityByUser } from '@/lib/conversations/repository'
import { documentDisplayName } from '@/lib/documents/display-name'
import { listProjectDocumentsAddedSince } from '@/lib/documents/repository'
import { loadRevisionLinks } from '@/lib/documents/revision-links-loader'
import { countOpenProjectIssues } from '@/lib/project-issues/repository'
import type { ProjectStanding } from './project-standing-types'
import { projectOverviewReader } from './service'

export const NEW_DOCUMENTS_NAMED = 20

export async function getProjectStanding(session: AuthorizedSession, projectId: string): Promise<ProjectStanding> {
  await requireProjectAccess(session, projectId, 'project:view')
  const { organizationId, userId } = session
  const [sees, activity] = await Promise.all([
    projectOverviewReader(session, projectId),
    lastProjectActivityByUser(organizationId, userId, [projectId]),
  ])
  const lastHere = activity[projectId]
  const [added, onDocuments, handedOver] = await Promise.all([
    lastHere === undefined
      ? []
      : listProjectDocumentsAddedSince(projectId, organizationId, {
          ...sees,
          since: new Date(lastHere),
          notBy: userId,
          limit: NEW_DOCUMENTS_NAMED + 1,
        }),
    countProjectAnnotations(organizationId, projectId, { ...sees, statuses: ['open'], assigneeUserId: userId }),
    countOpenProjectIssues(organizationId, projectId, { assigneeUserId: userId }),
  ])
  const named = added.slice(0, NEW_DOCUMENTS_NAMED)
  const revisions = named.length === 0 ? null : await loadRevisionLinks(session, named, sees.reader)
  return {
    projectId,
    newDocuments: named
      .filter((row) => !revisions?.get(row.id)?.supersededBy)
      .map((row) => ({ id: row.id, name: documentDisplayName(row) })),
    moreNew: added.length > named.length,
    yourPoints: onDocuments + handedOver,
  }
}
