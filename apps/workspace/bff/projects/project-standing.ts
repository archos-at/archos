import 'server-only'
import { ASSIGNEE_ME } from '@/lib/annotations/project-types'
import { listProjectAnnotations } from '@/lib/annotations/project-marks'
import type { AuthorizedSession } from '@/lib/auth/types'
import { requireProjectAccess } from '@/lib/authz/projects'
import { lastProjectActivityByUser } from '@/lib/conversations/repository'
import { documentDisplayName } from '@/lib/documents/display-name'
import { listProjectDocuments } from '@/lib/documents/repository'
import { calendarDayIn } from '@/lib/format'
import { officeTimeZone } from '@/lib/organizations/time-zone'
import { PROJECT_STANDING_ROWS, type ProjectStanding, type StandingDocument, type StandingPoint } from './project-standing-types'
import { projectOverviewReader } from './service'

export async function getProjectStanding(
  session: AuthorizedSession,
  projectId: string,
  now: Date = new Date()
): Promise<ProjectStanding> {
  await requireProjectAccess(session, projectId, 'project:view')
  const { organizationId, userId } = session
  const query = { status: 'open', order: 'due', limit: PROJECT_STANDING_ROWS } as const
  const [rows, activity, mine, all, timeZone] = await Promise.all([
    projectOverviewReader(session, projectId).then((sees) =>
      listProjectDocuments(projectId, organizationId, { ...sees, limit: PROJECT_STANDING_ROWS })
    ),
    lastProjectActivityByUser(organizationId, userId, [projectId]),
    listProjectAnnotations(session, projectId, { ...query, assignee: ASSIGNEE_ME }, now),
    listProjectAnnotations(session, projectId, query, now),
    officeTimeZone(organizationId),
  ])
  const lastHere = activity[projectId]
  const today = calendarDayIn(timeZone, now)
  const marks = [...mine.marks, ...all.marks.filter((mark) => !mine.marks.some((own) => own.id === mark.id))]

  return {
    projectId,
    documents: rows.map(
      (row): StandingDocument => ({
        id: row.id,
        name: documentDisplayName(row),
        createdAt: row.createdAt.toISOString(),
        isNew: lastHere !== undefined && row.createdBy !== userId && row.createdAt.toISOString() > lastHere,
      })
    ),
    points: marks.slice(0, PROJECT_STANDING_ROWS).map(
      (mark): StandingPoint => ({
        id: mark.id,
        documentId: mark.documentId,
        documentName: mark.documentName,
        text: mark.body,
        dueOn: mark.dueOn,
        overdue: mark.dueOn !== null && mark.dueOn < today,
        assignee: mark.assigneeUserId === userId ? 'you' : mark.assigneeName ? { name: mark.assigneeName } : null,
      })
    ),
  }
}
