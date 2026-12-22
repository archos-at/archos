import 'server-only'
import { countProjectAnnotations } from '@/lib/annotations/project-repository'
import type { AuthorizedSession } from '@/lib/auth/types'
import { requireProjectAccess } from '@/lib/authz/projects'
import { lastProjectActivityByUser } from '@/lib/conversations/repository'
import { documentDisplayName } from '@/lib/documents/display-name'
import { listProjectDocuments } from '@/lib/documents/repository'
import { loadRevisionLinks } from '@/lib/documents/revision-links-loader'
import type { ProjectStanding } from './project-standing-types'
import { projectOverviewReader } from './service'

const NEWEST = 20

export async function getProjectStanding(session: AuthorizedSession, projectId: string): Promise<ProjectStanding> {
  await requireProjectAccess(session, projectId, 'project:view')
  const { organizationId, userId } = session
  const [sees, activity] = await Promise.all([
    projectOverviewReader(session, projectId),
    lastProjectActivityByUser(organizationId, userId, [projectId]),
  ])
  const lastHere = activity[projectId]
  const [newest, yourPoints] = await Promise.all([
    lastHere === undefined ? [] : listProjectDocuments(projectId, organizationId, { ...sees, limit: NEWEST }),
    countProjectAnnotations(organizationId, projectId, { ...sees, statuses: ['open'], assigneeUserId: userId }),
  ])
  const since = newest.filter((row) => lastHere !== undefined && row.createdAt.toISOString() > lastHere)
  const theirs = since.filter((row) => row.createdBy !== userId)
  const revisions = theirs.length === 0 ? null : await loadRevisionLinks(session, theirs, sees.reader)
  return {
    projectId,
    newDocuments: theirs
      .filter((row) => !revisions?.get(row.id)?.supersededBy)
      .map((row) => ({ id: row.id, name: documentDisplayName(row) })),
    moreNew: since.length === NEWEST,
    yourPoints,
  }
}
