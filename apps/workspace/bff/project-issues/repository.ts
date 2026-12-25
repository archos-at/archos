import 'server-only'
import { and, asc, count, desc, eq, exists, gt, gte, inArray, isNotNull, isNull, lt, lte, max, or, sql, type SQL } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import type { DayInZone } from '@/lib/day-bound'
import { fromDayOn } from '@/lib/db/predicates'
import { projectIssueReplies, projectIssues, type ProjectIssueReplyRow, type ProjectIssueRow } from '@/lib/db/schema/project-issues'
import { projects } from '@/lib/db/schema/projects'
import { withTenant } from '@/lib/db/tenant-context'
import { isUuid } from '@/lib/ids'
import type { DueRange } from '@/lib/annotations/project-repository'
import { MAX_OPEN_PROJECT_ISSUES, MAX_REPLIES_PER_ISSUE, sameIssueText, type ProjectIssueStatus } from './vocabulary'
import type { HandedAnswer } from './wire'

export class TooManyOpenIssuesError extends Error {}
export class AnswerAlreadyHandedOverError extends Error {}
export class TooManyRepliesError extends Error {}

export type NewProjectIssue = Pick<ProjectIssueRow, 'organizationId' | 'projectId' | 'body' | 'assigneeUserId' | 'dueOn' | 'createdBy'> & {
  conversationId: string
  answerMessageId: string
  answer: HandedAnswer
}

export async function insertProjectIssue(values: NewProjectIssue, { again }: { again: boolean }): Promise<ProjectIssueRow> {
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
      if (!again) {
        const ofThisAnswer = await tx
          .select({ body: projectIssues.body })
          .from(projectIssues)
          .where(
            and(
              eq(projectIssues.organizationId, organizationId),
              eq(projectIssues.projectId, projectId),
              eq(projectIssues.answerMessageId, values.answerMessageId)
            )
          )
        if (ofThisAnswer.some((issue) => sameIssueText(issue.body, values.body))) throw new AnswerAlreadyHandedOverError()
      }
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

const touchedSince = (since: DayInZone) =>
  or(
    fromDayOn(projectIssues.updatedAt, since),
    exists(
      getDb()
        .select({ id: projectIssueReplies.id })
        .from(projectIssueReplies)
        .where(
          and(
            eq(projectIssueReplies.organizationId, projectIssues.organizationId),
            eq(projectIssueReplies.issueId, projectIssues.id),
            fromDayOn(projectIssueReplies.createdAt, since)
          )
        )
    )
  )

export interface ProjectIssueFilter {
  statuses?: readonly ProjectIssueStatus[]
  assigneeUserId?: string | null
  due?: DueRange | null
  since?: DayInZone | null
}

const OPEN_ONLY: readonly ProjectIssueStatus[] = ['open']

const issuesOf = (organizationId: string, projectIds: readonly string[], filter: ProjectIssueFilter) =>
  and(
    eq(projectIssues.organizationId, organizationId),
    inArray(projectIssues.projectId, [...projectIds]),
    inArray(projectIssues.status, [...(filter.statuses ?? OPEN_ONLY)]),
    ...(filter.assigneeUserId ? [eq(projectIssues.assigneeUserId, filter.assigneeUserId)] : []),
    ...dueWhere(filter.due),
    ...(filter.since ? [touchedSince(filter.since)] : [])
  )

export async function countProjectIssues(
  organizationId: string,
  projectIds: readonly string[],
  filter: ProjectIssueFilter = {}
): Promise<number> {
  if (projectIds.length === 0) return 0
  const [row] = await withTenant({ organizationId }, () =>
    getDb().select({ total: count() }).from(projectIssues).where(issuesOf(organizationId, projectIds, filter))
  )
  return Number(row?.total ?? 0)
}

export async function listProjectIssues(
  organizationId: string,
  projectIds: readonly string[],
  filter: ProjectIssueFilter = {}
): Promise<ProjectIssueRow[]> {
  if (projectIds.length === 0) return []
  return withTenant({ organizationId }, () =>
    getDb()
      .select()
      .from(projectIssues)
      .where(issuesOf(organizationId, projectIds, filter))
      .orderBy(sql`${projectIssues.dueOn} ASC NULLS LAST`, desc(projectIssues.number), asc(projectIssues.id))
      .limit(MAX_OPEN_PROJECT_ISSUES)
  )
}

export async function listIssuesOfConversation(organizationId: string, projectId: string, conversationId: string): Promise<ProjectIssueRow[]> {
  return withTenant({ organizationId }, () =>
    getDb()
      .select()
      .from(projectIssues)
      .where(
        and(
          eq(projectIssues.organizationId, organizationId),
          eq(projectIssues.projectId, projectId),
          eq(projectIssues.conversationId, conversationId),
          isNotNull(projectIssues.answerMessageId)
        )
      )
      .orderBy(asc(projectIssues.number))
  )
}

export async function insertIssueReply(
  values: Pick<ProjectIssueReplyRow, 'organizationId' | 'issueId' | 'body' | 'createdBy' | 'byAgent'>
): Promise<ProjectIssueReplyRow> {
  const { organizationId, issueId } = values
  return withTenant({ organizationId }, () =>
    getDb().transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`project_issue_replies:${issueId}`}, 0))`)
      const [written] = await tx.select({ total: count() }).from(projectIssueReplies).where(repliesOf(organizationId, issueId))
      if (Number(written?.total ?? 0) >= MAX_REPLIES_PER_ISSUE) throw new TooManyRepliesError()
      const [row] = await tx.insert(projectIssueReplies).values(values).returning()
      return row
    })
  )
}

const repliesOf = (organizationId: string, issueId: string) =>
  and(eq(projectIssueReplies.organizationId, organizationId), eq(projectIssueReplies.issueId, issueId))

export async function listIssueReplies(organizationId: string, issueId: string): Promise<ProjectIssueReplyRow[]> {
  return withTenant({ organizationId }, () =>
    getDb().select().from(projectIssueReplies).where(repliesOf(organizationId, issueId)).orderBy(asc(projectIssueReplies.createdAt), asc(projectIssueReplies.id))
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
