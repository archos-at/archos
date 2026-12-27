import 'server-only'
import { and, asc, desc, eq, isNotNull, isNull, ne, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { projectDecisions, type ProjectDecisionRow } from '@/lib/db/schema/project-decisions'
import { projects } from '@/lib/db/schema/projects'
import { withTenant } from '@/lib/db/tenant-context'
import { waitingFor, within, type DecisionScope } from './reach'

export type AwaitedDecision = Pick<ProjectDecisionRow, 'id' | 'projectId' | 'number' | 'folder' | 'statement' | 'createdAt' | 'remindedAt'> & { askedUserId: string }

const MOST_AWAITED = 200
export async function listAwaitedOf(organizationId: string, authorId: string): Promise<AwaitedDecision[]> {
  return withTenant({ organizationId }, () =>
    getDb()
      .select({
        id: projectDecisions.id,
        projectId: projectDecisions.projectId,
        number: projectDecisions.number,
        folder: projectDecisions.folder,
        statement: projectDecisions.statement,
        askedUserId: sql<string>`${projectDecisions.askedUserId}`,
        createdAt: projectDecisions.writtenAt,
        remindedAt: projectDecisions.remindedAt,
      })
      .from(projectDecisions)
      .innerJoin(projects, eq(projects.id, projectDecisions.projectId))
      .where(
        and(
          eq(projectDecisions.organizationId, organizationId),
          eq(projectDecisions.writtenBy, authorId),
          eq(projectDecisions.status, 'unconfirmed'),
          ne(projectDecisions.askedUserId, authorId),
          isNull(projectDecisions.returnedAt),
          ne(projects.status, 'closed')
        )
      )
      .orderBy(asc(projectDecisions.writtenAt))
      .limit(MOST_AWAITED)
  )
}

export async function projectOfDecision(organizationId: string, decisionId: string): Promise<string | null> {
  const [row] = await withTenant({ organizationId }, () =>
    getDb()
      .select({ projectId: projectDecisions.projectId })
      .from(projectDecisions)
      .where(and(eq(projectDecisions.organizationId, organizationId), eq(projectDecisions.id, decisionId)))
  )
  return row?.projectId ?? null
}

export async function markReminded({ organizationId, projectId, id, askedUserId, returnedAt }: ProjectDecisionRow, today: string, timeZone: string): Promise<boolean> {
  const marked = await withTenant({ organizationId }, () =>
    getDb()
      .update(projectDecisions)
      .set({ remindedAt: sql`now()`, returnedAt: null })
      .where(
        and(
          within({ organizationId, projectId }),
          eq(projectDecisions.id, id),
          eq(projectDecisions.status, 'unconfirmed'),
          sql`${projectDecisions.askedUserId} IS NOT DISTINCT FROM ${askedUserId}`,
          returnedAt === null
            ? and(isNull(projectDecisions.returnedAt), sql`(${projectDecisions.remindedAt} AT TIME ZONE ${timeZone})::date IS DISTINCT FROM ${today}::date`)
            : isNotNull(projectDecisions.returnedAt)
        )
      )
      .returning({ id: projectDecisions.id })
  )
  return marked.length > 0
}

/** Everybody who still has to say whether one that holds is over. */
export async function askedWhetherOver(scope: DecisionScope): Promise<string[]> {
  const rows = await withTenant({ organizationId: scope.organizationId }, () =>
    getDb().selectDistinct({ userId: projectDecisions.overAskedUserId }).from(projectDecisions).where(and(within(scope), isNotNull(projectDecisions.overAskedUserId)))
  )
  return rows.flatMap(({ userId }) => userId ?? [])
}

export interface WaitingDecisions {
  readonly waiting: number
  readonly newest: readonly (Pick<ProjectDecisionRow, 'statement' | 'internal' | 'overNote'> & { asksIfOver: boolean })[]
}
const NEWEST_SHOWN = 3

export async function waitingDecisionsOf(scope: DecisionScope, userId: string): Promise<WaitingDecisions> {
  const rows = await withTenant({ organizationId: scope.organizationId }, () =>
    getDb()
      .select({
        statement: projectDecisions.statement,
        internal: projectDecisions.internal,
        overNote: projectDecisions.overNote,
        asksIfOver: sql<boolean>`${projectDecisions.overAskedUserId} IS NOT NULL`,
        waiting: sql<number>`count(*) over ()`,
      })
      .from(projectDecisions)
      .where(and(within(scope), waitingFor(userId)))
      .orderBy(desc(projectDecisions.number))
      .limit(NEWEST_SHOWN)
  )
  return { waiting: Number(rows[0]?.waiting ?? 0), newest: rows }
}
