import 'server-only'
import { and, desc, eq } from 'drizzle-orm'
import { NO_DUE_DATE } from '@/lib/annotations/project-repository'
import { ASSIGNEE_ME, type ProjectMarksResponse } from '@/lib/annotations/project-types'
import { listProjectAnnotations } from '@/lib/annotations/project-marks'
import type { AuthorizedSession } from '@/lib/auth/types'
import { requireProjectAccess } from '@/lib/authz/projects'
import { lastProjectActivityByUser } from '@/lib/conversations/repository'
import { getDb } from '@/lib/db'
import { documents } from '@/lib/db/schema/documents'
import { documentDisplayName } from '@/lib/documents/display-name'
import { outsideHiddenFolders } from '@/lib/documents/repository'
import { documentVisibleTo } from '@/lib/documents/visibility'
import { calendarDayIn } from '@/lib/format'
import { officeTimeZone } from '@/lib/organizations/time-zone'
import type { ProjectOverviewReader } from './overview-query'
import { PROJECT_STANDING_ROWS, type ProjectStanding, type StandingDocument, type StandingPoint } from './project-standing-types'
import { projectOverviewReader } from './service'

async function newestDocuments(
  organizationId: string,
  projectId: string,
  { hiddenFolderIds, reader }: ProjectOverviewReader
) {
  return getDb()
    .select({
      id: documents.id,
      filename: documents.filename,
      displayName: documents.displayName,
      createdAt: documents.createdAt,
      createdBy: documents.createdBy,
    })
    .from(documents)
    .where(
      and(
        eq(documents.projectId, projectId),
        eq(documents.organizationId, organizationId),
        eq(documents.scope, 'project'),
        ...outsideHiddenFolders(hiddenFolderIds),
        documentVisibleTo(reader)
      )
    )
    .orderBy(desc(documents.createdAt), desc(documents.id))
    .limit(PROJECT_STANDING_ROWS)
}

export async function getProjectStanding(
  session: AuthorizedSession,
  projectId: string,
  now: Date = new Date()
): Promise<ProjectStanding> {
  await requireProjectAccess(session, projectId, 'project:view')
  const { organizationId, userId } = session
  const query = { status: 'open', order: 'due', limit: PROJECT_STANDING_ROWS } as const
  const [rows, activity, mine, all, timeZone] = await Promise.all([
    projectOverviewReader(session, projectId).then((reader) => newestDocuments(organizationId, projectId, reader)),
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
