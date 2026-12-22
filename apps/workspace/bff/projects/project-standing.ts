import 'server-only'
import { NO_DUE_DATE } from '@/lib/annotations/project-repository'
import { ASSIGNEE_ME, type ProjectMarksResponse } from '@/lib/annotations/project-types'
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
  const assigneeOf = (point: { assigneeUserId: string | null; assigneeName: string | null }): StandingPoint['assignee'] =>
    point.assigneeUserId === userId ? 'you' : point.assigneeName ? { name: point.assigneeName } : null
  const pointsOf = ({ marks, issues }: Pick<ProjectMarksResponse, 'marks' | 'issues'>): StandingPoint[] =>
    [
      ...marks.map((mark) => ({ ...mark, document: { id: mark.documentId, name: mark.documentName } })),
      ...issues.map((issue) => ({ ...issue, document: null })),
    ]
      .sort((a, b) => (a.dueOn ?? NO_DUE_DATE).localeCompare(b.dueOn ?? NO_DUE_DATE))
      .map((point) => ({
        id: point.id,
        document: point.document,
        text: point.body,
        dueOn: point.dueOn,
        overdue: point.dueOn !== null && point.dueOn < today,
        assignee: assigneeOf(point),
      }))
  const own = pointsOf(mine)
  const points = [...own, ...pointsOf(all).filter((point) => !own.some((mark) => mark.id === point.id))]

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
    points: points.slice(0, PROJECT_STANDING_ROWS),
  }
}
