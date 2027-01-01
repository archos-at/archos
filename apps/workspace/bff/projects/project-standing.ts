import 'server-only'
import { countProjectAnnotations, type DueRange } from '@/lib/annotations/project-repository'
import type { AuthorizedSession } from '@/lib/auth/types'
import { requireProjectAccess } from '@/lib/authz/projects'
import { lastProjectActivityByUser } from '@/lib/conversations/repository'
import { documentTitle } from '@/lib/documents/display-name'
import type { DocumentReader } from '@/lib/documents/document-reader'
import { listProjectDocumentsAddedSince, type DocumentListRow } from '@/lib/documents/repository'
import { projectShelf } from '@/lib/documents/shelf'
import { loadRevisionLinks } from '@/lib/documents/revision-links-loader'
import { calendarDayIn } from '@/lib/format'
import { officeTimeZone } from '@/lib/organizations/time-zone'
import { countProjectIssues } from '@/lib/project-issues/repository'
import type { ProjectStanding } from './project-standing-types'
import { projectOverviewReader } from './overview-reader'

export const NEW_DOCUMENTS_NAMED = 20
const NEW_DOCUMENTS_READ = 60

async function withoutReplaced(
  session: AuthorizedSession,
  added: DocumentListRow[],
  reader: DocumentReader,
): Promise<DocumentListRow[]> {
  if (added.length === 0) return added
  try {
    const revisions = await loadRevisionLinks(session, added, reader)
    return added.filter((row) => !revisions.get(row.id)?.supersededBy)
  } catch (error) {
    console.error('[project-standing] which revisions were replaced could not be read:', error)
    return added
  }
}

export async function getProjectStanding(session: AuthorizedSession, projectId: string, now: Date = new Date()): Promise<ProjectStanding> {
  await requireProjectAccess(session, projectId, 'project:view')
  const { organizationId, userId } = session
  const [sees, activity, timeZone] = await Promise.all([
    projectOverviewReader(session, projectId),
    lastProjectActivityByUser(organizationId, userId, [projectId]),
    officeTimeZone(organizationId),
  ])
  const pointsOf = async (due: DueRange | null): Promise<number> => {
    const [onDocuments, handedOver] = await Promise.all([
      countProjectAnnotations(organizationId, [projectShelf(projectId)], { ...sees, statuses: ['open'], assigneeUserId: userId, due }),
      countProjectIssues(organizationId, [projectId], { assigneeUserId: userId, due }),
    ])
    return onDocuments + handedOver
  }
  const lastHere = activity[projectId]
  const [added, yourPoints, yourOverduePoints] = await Promise.all([
    lastHere === undefined
      ? []
      : listProjectDocumentsAddedSince(projectId, organizationId, {
          ...sees,
          since: new Date(lastHere),
          notBy: userId,
          limit: NEW_DOCUMENTS_READ,
        }),
    pointsOf(null),
    pointsOf({ before: calendarDayIn(timeZone, now) }),
  ])
  const current = await withoutReplaced(session, added, sees.reader)
  return {
    projectId,
    newDocuments: current.slice(0, NEW_DOCUMENTS_NAMED).map((row) => ({ id: row.id, name: documentTitle(row) })),
    moreNew: current.length > NEW_DOCUMENTS_NAMED,
    yourPoints,
    yourOverduePoints,
  }
}
