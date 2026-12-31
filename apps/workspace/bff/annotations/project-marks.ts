import 'server-only'
import { z } from 'zod'
import { BadRequestError } from '@/lib/api/errors'
import { userIdOf } from '@/lib/auth/me'
import type { AuthorizedSession } from '@/lib/auth/types'
import { getRestrictedFolderIds } from '@/lib/authz/folder-access'
import type { Document } from '@/lib/db/schema/documents'
import { canWriteDocument } from '@/lib/documents/can-write'
import { documentTitle } from '@/lib/documents/display-name'
import { countRequestsAcross } from '@/lib/inbox/inbox-lanes'
import { officeSince } from '@/lib/organizations/office-since'
import { officeTimeZone } from '@/lib/organizations/time-zone'
import { addCalendarDays, calendarDayIn } from '@/lib/format'
import { countProjectIssues, type ProjectIssueFilter } from '@/lib/project-issues/repository'
import { issuesOfViewableProjects } from '@/lib/project-issues/service'
import { PROJECT_ISSUE_STATUSES, type ProjectIssueStatus } from '@/lib/project-issues/vocabulary'
import { reachFor, reachHiddenFolderIds, reachReader, reachShelves, type SearchReach } from '@/lib/search/reach'
import { inPool } from '@/lib/utils/in-pool'
import {
  countProjectAnnotations,
  listProjectAnnotationPage,
  selectionReachesRestrictedDocuments,
  type DueRange,
  type ProjectAnnotationRecord,
  type ProjectMarkCursor,
} from './project-repository'
import {
  DUE_SOON_DAYS,
  PROJECT_MARKS_CURSOR_MAX_LENGTH,
  type IssueListQuery,
  type ListedIssueStatus,
  type ListedProjectIssue,
  type ProjectMarkDue,
  type ProjectMarksResponse,
  type ProjectMarkView,
} from './project-types'
import { annotationDirectory, documentAnnotationViews } from './service'
import { ANNOTATION_STATUSES, CLOSED_ANNOTATION_STATUSES, LIVE_ANNOTATION_STATUSES, type AnnotationStatus } from './types'

const STATUSES: Record<ListedIssueStatus, { onDocuments: readonly AnnotationStatus[]; handedOver: readonly ProjectIssueStatus[] }> = {
  open: { onDocuments: ['open'], handedOver: ['open'] },
  proposed: { onDocuments: ['proposed'], handedOver: [] },
  'all-live': { onDocuments: LIVE_ANNOTATION_STATUSES, handedOver: ['open'] },
  closed: { onDocuments: CLOSED_ANNOTATION_STATUSES, handedOver: ['resolved', 'dismissed'] },
  all: { onDocuments: ANNOTATION_STATUSES, handedOver: PROJECT_ISSUE_STATUSES },
}

const DOCUMENTS_AT_ONCE = 8

export function dueRangeOf(due: ProjectMarkDue | undefined, today: string): DueRange | null {
  if (due === 'overdue') return { before: today }
  if (due === 'soon') return { from: today, through: addCalendarDays(today, DUE_SOON_DAYS) }
  return null
}

const cursorSchema = z.object({
  u: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  n: z.string().max(PROJECT_MARKS_CURSOR_MAX_LENGTH),
  d: z.guid(),
  k: z.number().int().min(0),
})

export function encodeProjectMarkCursor(cursor: ProjectMarkCursor): string {
  return Buffer.from(
    JSON.stringify({ u: cursor.due, n: cursor.name, d: cursor.documentId, k: cursor.number }),
    'utf8'
  ).toString('base64url')
}

export function decodeProjectMarkCursor(encoded: string): ProjectMarkCursor {
  let parsed: unknown = null
  try {
    parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'))
  } catch {
    // Falls through to the refusal below.
  }
  const result = cursorSchema.safeParse(parsed)
  if (!result.success) throw new BadRequestError('Invalid cursor.', { field: 'cursor' })
  return { due: result.data.u, name: result.data.n, documentId: result.data.d, number: result.data.k }
}

function byDocument(records: readonly ProjectAnnotationRecord[]): { doc: Document; records: ProjectAnnotationRecord[] }[] {
  const groups = new Map<string, { doc: Document; records: ProjectAnnotationRecord[] }>()
  for (const record of records) {
    const group = groups.get(record.documentId) ?? { doc: record.document, records: [] }
    group.records.push(record)
    groups.set(record.documentId, group)
  }
  return [...groups.values()]
}

interface HandedOver {
  issues: ListedProjectIssue[]
  total: number
}

async function handedOverIssues(session: AuthorizedSession, reach: SearchReach, filter: ProjectIssueFilter): Promise<HandedOver> {
  if (filter.statuses?.length === 0) return { issues: [], total: 0 }
  const names = projectNames(reach)
  const projectIds = [...names.keys()]
  const [issues, total] = await Promise.all([
    issuesOfViewableProjects(session, projectIds, filter),
    countProjectIssues(session.organizationId, projectIds, filter),
  ])
  return { issues: issues.map((issue) => ({ ...issue, projectName: names.get(issue.projectId) ?? null })), total }
}

const projectNames = (reach: SearchReach): ReadonlyMap<string, string> =>
  new Map(reach.projects.map(({ project }) => [project.id, project.name]))

export async function listIssues(
  session: AuthorizedSession,
  query: IssueListQuery,
  now: Date = new Date()
): Promise<ProjectMarksResponse> {
  const { projectId } = query
  const cursor = query.cursor ? decodeProjectMarkCursor(query.cursor) : null
  const reach = await reachFor(session, projectId ? { kind: 'project', projectId } : { kind: 'office' })
  const [timeZone, since] = await Promise.all([
    officeTimeZone(session.organizationId),
    officeSince(session.organizationId, query.since, now),
  ])
  const { organizationId } = session
  const shelves = reachShelves(reach)
  const statuses = STATUSES[query.status]
  const filter = {
    assigneeUserId: query.assignee === undefined ? null : userIdOf(query.assignee, session),
    due: dueRangeOf(query.due, calendarDayIn(timeZone, now)),
    anchor: query.anchor,
    since,
  }
  const selection = {
    ...filter,
    reader: reachReader(reach),
    hiddenFolderIds: reachHiddenFolderIds(reach),
    statuses: statuses.onDocuments,
  }
  const order = query.order ?? (projectId ? 'document' : 'due')
  const [page, firstPage] = await Promise.all([
    listProjectAnnotationPage(organizationId, shelves, { ...selection, order, cursor, limit: query.limit }),
    cursor
      ? null
      : Promise.all([
          handedOverIssues(session, reach, { ...filter, statuses: query.anchor ? [] : statuses.handedOver }),
          countProjectAnnotations(organizationId, shelves, selection),
          filter.assigneeUserId === session.userId ? countRequestsAcross(session, projectId) : null,
          projectId
            ? getRestrictedFolderIds(organizationId, projectId).then((restrictedFolderIds) =>
                selectionReachesRestrictedDocuments(organizationId, shelves, { ...selection, restrictedFolderIds })
              )
            : null,
        ]),
  ])
  const marks = await markViews(session, page.records, projectNames(reach))
  const nextCursor = page.next ? encodeProjectMarkCursor(page.next) : null
  const dated = since ? { since: since.day } : {}
  if (!firstPage) return { marks, issues: [], nextCursor, ...dated }
  const [handedOver, onDocuments, alsoWaiting, restricted] = firstPage
  const issuesNotListed = handedOver.total - handedOver.issues.length
  return {
    marks,
    issues: handedOver.issues,
    nextCursor,
    total: onDocuments + handedOver.total,
    ...(issuesNotListed > 0 ? { issuesNotListed } : {}),
    ...(restricted === null ? {} : { restricted }),
    ...dated,
    ...(alsoWaiting ? { alsoWaiting } : {}),
  }
}

async function markViews(
  session: AuthorizedSession,
  records: readonly ProjectAnnotationRecord[],
  names: ReadonlyMap<string, string>
): Promise<ProjectMarkView[]> {
  if (records.length === 0) return []
  const people = await annotationDirectory(session.organizationId)
  const projected = await inPool(byDocument(records), DOCUMENTS_AT_ONCE, async ({ doc, records: onDocument }) =>
    documentAnnotationViews(session, doc, onDocument, { writable: await canWriteDocument(session, doc.id), names: people })
  )
  const views = new Map(projected.flat().map((view) => [view.id, view]))
  return records.flatMap((record) => {
    const view = views.get(record.id)
    if (!view) return []
    const { projectId } = record.document
    return [
      {
        ...view,
        documentName: documentTitle(record.document),
        projectId,
        projectName: projectId ? (names.get(projectId) ?? null) : null,
      },
    ]
  })
}
