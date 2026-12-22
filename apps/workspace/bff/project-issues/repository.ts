import 'server-only'
import { and, asc, count, desc, eq, gt, gte, isNotNull, isNull, lt, lte, max, sql, type SQL } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { projectIssues, type ProjectIssueRow } from '@/lib/db/schema/project-issues'
import { projects } from '@/lib/db/schema/projects'
import { withTenant } from '@/lib/db/tenant-context'
import { isUuid } from '@/lib/ids'
import type { DueRange } from '@/lib/annotations/project-repository'
import { MAX_OPEN_PROJECT_ISSUES, type ProjectIssueStatus } from './vocabulary'
import type { HandedAnswer } from './wire'

export class TooManyOpenIssuesError extends Error {}

export type NewProjectIssue = Pick<ProjectIssueRow, 'organizationId' | 'projectId' | 'body' | 'assigneeUserId' | 'dueOn' | 'createdBy'> & {
  conversationId: string
  answerMessageId: string
  answer: HandedAnswer
}

export async function insertProjectIssue(values: NewProjectIssue): Promise<ProjectIssueRow> {
  const { organizationId, projectId } = values
  return withTenant({ organizationId }, () =>
    getDb().transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`project_issues:${projectId}`}, 0))`)
      const [taken] = await tx
        .select({
          highest: max(projectIssues.number),
          open: count(sql`CASE WHEN ${projectIssues.status} = 'open' THEN 1 END`),
        })
        .from(projectIssues)
        .where(and(eq(projectIssues.organizationId, organizationId), eq(projectIssues.projectId, projectId)))
      if (Number(taken?.open ?? 0) >= MAX_OPEN_PROJECT_ISSUES) throw new TooManyOpenIssuesError()
      const [row] = await tx
        .insert(projectIssues)
        .values({ ...values, number: Number(taken?.highest ?? 0) + 1 })
        .returning()
      return row
    })
  )
}

function dueWhere(due: DueRange | null | undefined): SQL[] {
  if (!due) return []
  if ('before' in due) return [lt(projectIssues.dueOn, due.before)]
  return [gte(projectIssues.dueOn, due.from), lte(projectIssues.dueOn, due.through)]
}

type OpenIssueFilter = { assigneeUserId?: string | null; due?: DueRange | null }

const openIssues = (organizationId: string, projectId: string, filter: OpenIssueFilter) =>
  and(
    eq(projectIssues.organizationId, organizationId),
    eq(projectIssues.projectId, projectId),
    eq(projectIssues.status, 'open'),
    ...(filter.assigneeUserId ? [eq(projectIssues.assigneeUserId, filter.assigneeUserId)] : []),
    ...dueWhere(filter.due)
  )

export async function countOpenProjectIssues(organizationId: string, projectId: string, filter: OpenIssueFilter = {}): Promise<number> {
  const [row] = await withTenant({ organizationId }, () =>
    getDb().select({ total: count() }).from(projectIssues).where(openIssues(organizationId, projectId, filter))
  )
  return Number(row?.total ?? 0)
}

export async function listOpenProjectIssues(
  organizationId: string,
  projectId: string,
  filter: OpenIssueFilter = {}
): Promise<ProjectIssueRow[]> {
  return withTenant({ organizationId }, () =>
    getDb()
      .select()
      .from(projectIssues)
      .where(openIssues(organizationId, projectId, filter))
      .orderBy(sql`${projectIssues.dueOn} ASC NULLS LAST`, desc(projectIssues.number))
      .limit(MAX_OPEN_PROJECT_ISSUES)
  )
}

const oneIssue = (organizationId: string, projectId: string, issueId: string) =>
  and(eq(projectIssues.organizationId, organizationId), eq(projectIssues.projectId, projectId), eq(projectIssues.id, issueId))

export async function findProjectIssue(organizationId: string, projectId: string, issueId: string): Promise<ProjectIssueRow | null> {
  if (!isUuid(issueId)) return null
  const [row] = await withTenant({ organizationId }, () =>
    getDb().select().from(projectIssues).where(oneIssue(organizationId, projectId, issueId)).limit(1)
  )
  return row ?? null
}

export type ProjectIssueChanges = Partial<Pick<ProjectIssueRow, 'body' | 'assigneeUserId' | 'dueOn' | 'status' | 'closedBy' | 'closedAt'>>

export async function updateProjectIssue(
  organizationId: string,
  projectId: string,
  issueId: string,
  expected: ProjectIssueStatus,
  changes: ProjectIssueChanges
): Promise<ProjectIssueRow | null> {
  const [row] = await withTenant({ organizationId }, () =>
    getDb()
      .update(projectIssues)
      .set({ ...changes, updatedAt: sql`now()` })
      .where(and(oneIssue(organizationId, projectId, issueId), eq(projectIssues.status, expected)))
      .returning()
  )
  return row ?? null
}

export type DueIssue = Pick<ProjectIssueRow, 'id' | 'organizationId' | 'projectId' | 'number' | 'body'> & {
  assigneeUserId: string
  dueOn: string
}

const dueWithin = (window: { from: string; through: string }) =>
  and(
    eq(projectIssues.status, 'open'),
    isNotNull(projectIssues.assigneeUserId),
    gte(projectIssues.dueOn, window.from),
    lte(projectIssues.dueOn, window.through),
    isNull(projects.deletedAt)
  )

const inItsProject = and(eq(projects.id, projectIssues.projectId), eq(projects.organizationId, projectIssues.organizationId))

export async function listOrganizationsWithDueIssues(window: { from: string; through: string }, limit: number): Promise<string[]> {
  const rows = await getDb()
    .selectDistinct({ organizationId: projectIssues.organizationId })
    .from(projectIssues)
    .innerJoin(projects, inItsProject)
    .where(dueWithin(window))
    .orderBy(asc(projectIssues.organizationId))
    .limit(limit)
  return rows.map((row) => row.organizationId)
}

export async function listDueIssuesPage(
  organizationId: string,
  window: { from: string; through: string },
  after: string | null,
  limit: number
): Promise<DueIssue[]> {
  const rows = await withTenant({ organizationId }, () =>
    getDb()
      .select({
        id: projectIssues.id,
        organizationId: projectIssues.organizationId,
        projectId: projectIssues.projectId,
        number: projectIssues.number,
        body: projectIssues.body,
        assigneeUserId: projectIssues.assigneeUserId,
        dueOn: projectIssues.dueOn,
      })
      .from(projectIssues)
      .innerJoin(projects, inItsProject)
      .where(
        and(
          eq(projectIssues.organizationId, organizationId),
          dueWithin(window),
          after ? gt(projectIssues.id, after) : undefined
        )
      )
      .orderBy(asc(projectIssues.id))
      .limit(limit)
  )
  return rows.flatMap((row) => (row.assigneeUserId && row.dueOn ? [{ ...row, assigneeUserId: row.assigneeUserId, dueOn: row.dueOn }] : []))
}
