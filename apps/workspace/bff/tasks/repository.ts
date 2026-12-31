import 'server-only'
import { and, desc, eq, inArray, isNotNull, isNull, lt, notInArray, or, sql, type SQL } from 'drizzle-orm'
import type { DayInZone } from '@/lib/day-bound'
import { getDb } from '@/lib/db'
import { fromDayOn } from '@/lib/db/predicates'
import { withTenant } from '@/lib/db/tenant-context'
import { CURSOR_TIMESTAMP_FORMAT, type DocumentListCursor } from '@/lib/documents/list-cursor'
import { SCHEDULE_SKIPPED_BECAUSE } from '@/lib/projects/project-status'
import type { TaskRunReviewFilter } from './task-wire'
import { RUN_STATUSES_WITH_A_JOB, TASK_RUN_LIFECYCLE, type TaskKind } from './task-vocabulary'
import { projects } from '@/lib/db/schema/projects'
import { documents } from '@/lib/db/schema/documents'
import { conversations } from '@/lib/db/schema/conversations'
import { messages } from '@/lib/db/schema/messages'
import { conversationOpenToProjectReaders } from '@/lib/conversations/repository'
import { taskDefinitions, taskRuns, type NewTaskDefinition, type NewTaskRun, type StartingRun, type TaskDefinition, type TaskRun, type TaskRunStatus } from '@/lib/db/schema/task-model'
import { isUuid } from '@/lib/ids'

export const REJECTED_REVIEWS_CARRIED = 3

export async function insertDefinition(values: NewTaskDefinition): Promise<TaskDefinition> {
  const db = getDb()
  const [row] = await db.insert(taskDefinitions).values(values).returning()
  return row
}

export async function insertDefinitionWithRun(
  definition: NewTaskDefinition,
  run: Omit<NewTaskRun, 'definitionId'>,
): Promise<{ definition: TaskDefinition; run: TaskRun }> {
  const db = getDb()
  return db.transaction(async (tx) => {
    const [insertedDefinition] = await tx.insert(taskDefinitions).values(definition).returning()
    const [insertedRun] = await tx
      .insert(taskRuns)
      .values({ ...run, definitionId: insertedDefinition.id })
      .returning()
    return { definition: insertedDefinition, run: insertedRun }
  })
}

function afterCursor(
  createdAt: typeof taskRuns.createdAt | typeof taskDefinitions.createdAt,
  id: typeof taskRuns.id | typeof taskDefinitions.id,
  cursor: DocumentListCursor | null,
): SQL | undefined {
  if (!cursor) return undefined
  return sql`(${createdAt}, ${id}) < ((${cursor.createdAt})::timestamp AT TIME ZONE 'UTC', ${cursor.id}::uuid)`
}

export interface KeysetPage<T> {
  rows: T[]
  next: DocumentListCursor | null
}

function toPage<T extends { id: string }>(
  fetched: Array<{ row: T; cursorAt: string }>,
  limit: number,
): KeysetPage<T> {
  const rows = fetched.slice(0, limit)
  const last = rows.at(-1)
  return {
    rows: rows.map((entry) => entry.row),
    next: fetched.length > limit && last ? { createdAt: last.cursorAt, id: last.row.id } : null,
  }
}

export async function listDefinitionPage(
  projectId: string,
  organizationId: string,
  options: { limit: number; cursor: DocumentListCursor | null },
): Promise<KeysetPage<TaskDefinition>> {
  const db = getDb()
  const fetched = await db
    .select({
      row: taskDefinitions,
      cursorAt: sql<string>`to_char(${taskDefinitions.createdAt} AT TIME ZONE 'UTC', ${CURSOR_TIMESTAMP_FORMAT})`,
    })
    .from(taskDefinitions)
    .where(
      and(
        eq(taskDefinitions.projectId, projectId),
        eq(taskDefinitions.organizationId, organizationId),
        or(sql`${taskDefinitions.trigger} <> 'once'`, isNotNull(taskDefinitions.dueAt)),
        afterCursor(taskDefinitions.createdAt, taskDefinitions.id, options.cursor),
      ),
    )
    .orderBy(desc(taskDefinitions.createdAt), desc(taskDefinitions.id))
    .limit(options.limit + 1)
  return toPage(fetched, options.limit)
}

export interface RunPageFilter {
  definitionId?: string
  kind?: TaskKind
  status?: TaskRunStatus
  review?: TaskRunReviewFilter
  since?: DayInZone | null
}

function reviewCondition(review: TaskRunReviewFilter | undefined): SQL | undefined {
  if (!review) return undefined
  return review === 'none' ? isNull(taskRuns.review) : eq(taskRuns.review, review)
}

export async function listRunPage(
  projectId: string,
  organizationId: string,
  options: { limit: number; cursor: DocumentListCursor | null } & RunPageFilter,
): Promise<KeysetPage<TaskRun>> {
  const db = getDb()
  const fetched = await db
    .select({
      row: taskRuns,
      cursorAt: sql<string>`to_char(${taskRuns.createdAt} AT TIME ZONE 'UTC', ${CURSOR_TIMESTAMP_FORMAT})`,
    })
    .from(taskRuns)
    .where(
      and(
        eq(taskRuns.projectId, projectId),
        eq(taskRuns.organizationId, organizationId),
        options.definitionId ? eq(taskRuns.definitionId, options.definitionId) : undefined,
        options.kind ? eq(taskRuns.kind, options.kind) : undefined,
        options.status ? eq(taskRuns.status, options.status) : undefined,
        reviewCondition(options.review),
        options.since ? fromDayOn(taskRuns.createdAt, options.since) : undefined,
        afterCursor(taskRuns.createdAt, taskRuns.id, options.cursor),
      ),
    )
    .orderBy(desc(taskRuns.createdAt), desc(taskRuns.id))
    .limit(options.limit + 1)
  return toPage(fetched, options.limit)
}

export async function findDefinition(
  definitionId: string,
  organizationId: string,
): Promise<TaskDefinition | null> {
  const db = getDb()
  const [row] = await db
    .select()
    .from(taskDefinitions)
    .where(
      and(
        eq(taskDefinitions.id, definitionId),
        eq(taskDefinitions.organizationId, organizationId),
      ),
    )
    .limit(1)
  return row ?? null
}

export type DefinitionUpdate = Partial<
  Pick<
    TaskDefinition,
    | 'title'
    | 'plan'
    | 'trigger'
    | 'enabled'
    | 'scheduleCron'
    | 'scheduleTimezone'
    | 'nextRunAt'
    | 'dueAt'
    | 'pinnedAt'
    | 'updatedAt'
  >
>

export async function updateDefinition(
  definitionId: string,
  organizationId: string,
  patch: DefinitionUpdate,
): Promise<TaskDefinition | null> {
  const db = getDb()
  const [row] = await db
    .update(taskDefinitions)
    .set(patch)
    .where(
      and(
        eq(taskDefinitions.id, definitionId),
        eq(taskDefinitions.organizationId, organizationId),
      ),
    )
    .returning()
  return row ?? null
}

export async function deleteDefinition(
  definitionId: string,
  organizationId: string,
): Promise<boolean> {
  const db = getDb()
  const deleted = await db
    .delete(taskDefinitions)
    .where(
      and(
        eq(taskDefinitions.id, definitionId),
        eq(taskDefinitions.organizationId, organizationId),
      ),
    )
    .returning({ id: taskDefinitions.id })
  return deleted.length > 0
}

export async function ranWhenDelegated(definitionId: string, organizationId: string): Promise<boolean> {
  const rows = await getDb()
    .select({ id: taskRuns.id })
    .from(taskRuns)
    .where(
      and(
        eq(taskRuns.definitionId, definitionId),
        eq(taskRuns.organizationId, organizationId),
        eq(taskRuns.trigger, 'delegated'),
      ),
    )
    .limit(1)
  return rows.length > 0
}

export async function rearmOneShotsSkippedWhileParked(projectId: string, organizationId: string): Promise<TaskDefinition[]> {
  const db = getDb()
  const skipped = Object.values(SCHEDULE_SKIPPED_BECAUSE)
  const rows = await withTenant({ organizationId }, () =>
    db
      .update(taskDefinitions)
      .set({ nextRunAt: sql`now()` })
      .where(
        and(
          eq(taskDefinitions.projectId, projectId),
          eq(taskDefinitions.organizationId, organizationId),
          eq(taskDefinitions.trigger, 'once'),
          isNotNull(taskDefinitions.dueAt),
          eq(taskDefinitions.enabled, true),
          sql`${taskDefinitions.nextRunAt} IS NULL`,
          sql`EXISTS (SELECT 1 FROM ${projects} p WHERE p.id = ${taskDefinitions.projectId} AND p.status = 'active' AND p.deleted_at IS NULL)`,
          sql`EXISTS (SELECT 1 FROM ${taskRuns} r WHERE r.definition_id = ${taskDefinitions.id} AND r.status = 'skipped' AND r.error IN (${sql.join(
            skipped.map((reason) => sql`${reason}`),
            sql`, `
          )}))`,
          sql`NOT EXISTS (SELECT 1 FROM ${taskRuns} r WHERE r.definition_id = ${taskDefinitions.id} AND r.status <> 'skipped')`
        )
      )
      .returning()
  )
  return rows
}

export interface SubjectDocumentPlace {
  projectId: string | null
  folderId: string | null
}

const SUBJECT_LOOKUP_LIMIT = 500

export async function findSubjectDocumentPlaces(
  organizationId: string,
  documentIds: readonly string[],
): Promise<Map<string, SubjectDocumentPlace>> {
  const uuids = [...new Set(documentIds)].filter((id) => isUuid(id)).slice(0, SUBJECT_LOOKUP_LIMIT)
  if (uuids.length === 0) return new Map()
  const db = getDb()
  const rows = await db
    .select({ id: documents.id, projectId: documents.projectId, folderId: documents.folderId })
    .from(documents)
    .where(and(eq(documents.organizationId, organizationId), inArray(documents.id, uuids)))
    .limit(SUBJECT_LOOKUP_LIMIT)
  return new Map(rows.map((row) => [String(row.id), { projectId: row.projectId ?? null, folderId: row.folderId ?? null }]))
}

export async function listRunsByIds(organizationId: string, runIds: readonly string[]): Promise<TaskRun[]> {
  const uuids = [...new Set(runIds)].filter((id) => isUuid(id)).slice(0, SUBJECT_LOOKUP_LIMIT)
  if (uuids.length === 0) return []
  const db = getDb()
  return db
    .select()
    .from(taskRuns)
    .where(and(eq(taskRuns.organizationId, organizationId), inArray(taskRuns.id, uuids)))
    .limit(SUBJECT_LOOKUP_LIMIT)
}

export async function listLastRuns(
  organizationId: string,
  definitionIds: readonly string[],
  { grounded = false }: { grounded?: boolean } = {},
): Promise<TaskRun[]> {
  if (definitionIds.length === 0) return []
  const db = getDb()
  const last = db
    .select({ id: taskRuns.id })
    .from(taskRuns)
    .where(
      and(
        eq(taskRuns.definitionId, taskDefinitions.id),
        eq(taskRuns.organizationId, organizationId),
        grounded ? sql`jsonb_typeof(${taskRuns.plan}->'groundingSnapshot') = 'object'` : undefined,
      ),
    )
    .orderBy(desc(taskRuns.createdAt), desc(taskRuns.id))
    .limit(1)
    .as('last')
  const found = await db
    .select({ id: last.id })
    .from(taskDefinitions)
    .innerJoinLateral(last, sql`true`)
    .where(and(eq(taskDefinitions.organizationId, organizationId), inArray(taskDefinitions.id, [...definitionIds])))
  return listRunsByIds(organizationId, found.map((run) => run.id))
}

/** Records the run and ends the start it came from in one step. A run recorded before is answered as it stands. */
export async function insertRun(values: NewTaskRun): Promise<TaskRun> {
  return getDb().transaction(async (tx) => {
    const [inserted] = await tx.insert(taskRuns).values(values).onConflictDoNothing({ target: taskRuns.id }).returning()
    if (!inserted) {
      const [recorded] = await tx.select().from(taskRuns).where(and(eq(taskRuns.id, String(values.id)), eq(taskRuns.organizationId, values.organizationId)))
      return recorded
    }
    if (!inserted.definitionId) return inserted
    await tx
      .update(taskDefinitions)
      .set({
        lastRunAt: inserted.createdAt,
        startingRun: sql`CASE WHEN ${taskDefinitions.startingRun} ->> 'runId' = ${inserted.id} THEN NULL ELSE ${taskDefinitions.startingRun} END`,
      })
      .where(and(eq(taskDefinitions.id, inserted.definitionId), eq(taskDefinitions.organizationId, inserted.organizationId)))
    return inserted
  })
}

/** What a start sends, kept before it is sent. */
export async function keepWhatStarts(definitionId: string, organizationId: string, runId: string, sent: NonNullable<StartingRun['sent']>): Promise<void> {
  await getDb()
    .update(taskDefinitions)
    .set({ startingRun: sql`${taskDefinitions.startingRun} || ${JSON.stringify({ sent })}::jsonb` })
    .where(
      and(
        eq(taskDefinitions.id, definitionId),
        eq(taskDefinitions.organizationId, organizationId),
        sql`${taskDefinitions.startingRun} ->> 'runId' = ${runId}`,
      ),
    )
}

export async function findRunInProject(
  runId: string,
  projectId: string,
  organizationId: string,
): Promise<TaskRun | null> {
  const db = getDb()
  const [row] = await db
    .select()
    .from(taskRuns)
    .where(
      and(
        eq(taskRuns.id, runId),
        eq(taskRuns.projectId, projectId),
        eq(taskRuns.organizationId, organizationId),
      ),
    )
    .limit(1)
  return row ?? null
}

export async function countActiveRunsInProject(projectId: string, organizationId: string): Promise<number> {
  const db = getDb()
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(taskRuns)
    .where(
      and(
        eq(taskRuns.projectId, projectId),
        eq(taskRuns.organizationId, organizationId),
        inArray(taskRuns.status, [...ACTIVE_RUN_STATUSES]),
      ),
    )
  return Number(row?.n ?? 0)
}

export async function hasRunInProgress(definitionId: string, organizationId: string): Promise<boolean> {
  const rows = await getDb()
    .select({ id: taskRuns.id })
    .from(taskRuns)
    .where(
      and(
        eq(taskRuns.definitionId, definitionId),
        eq(taskRuns.organizationId, organizationId),
        inArray(taskRuns.status, [...RUN_STATUSES_WITH_A_JOB]),
      ),
    )
    .limit(1)
  return rows.length > 0
}

export async function findRunById(runId: string): Promise<TaskRun | null> {
  const db = getDb()
  const [row] = await db.select().from(taskRuns).where(eq(taskRuns.id, runId)).limit(1)
  return row ?? null
}

export async function findRunByBackendJobId(backendJobId: string): Promise<TaskRun | null> {
  const db = getDb()
  const [row] = await db
    .select()
    .from(taskRuns)
    .where(eq(taskRuns.backendJobId, backendJobId))
    .limit(1)
  return row ?? null
}

export async function updateRun(
  runId: string,
  organizationId: string,
  patch: Partial<Omit<NewTaskRun, 'id' | 'organizationId' | 'projectId'>>,
): Promise<TaskRun | null> {
  const db = getDb()
  const [row] = await db
    .update(taskRuns)
    .set({ ...patch, updatedAt: new Date() })
    .where(and(eq(taskRuns.id, runId), eq(taskRuns.organizationId, organizationId)))
    .returning()
  return row ?? null
}

export async function markRunStarted(
  runId: string,
  organizationId: string,
  startedAt: Date,
): Promise<boolean> {
  const db = getDb()
  const rows = await db
    .update(taskRuns)
    .set({ status: 'running', startedAt, updatedAt: new Date() })
    .where(
      and(
        eq(taskRuns.id, runId),
        eq(taskRuns.organizationId, organizationId),
        inArray(taskRuns.status, [...TASK_RUN_LIFECYCLE.sourcesOf('start')]),
      ),
    )
    .returning({ id: taskRuns.id })
  return rows.length > 0
}

const ACTIVE_RUN_STATUSES = TASK_RUN_LIFECYCLE.liveStates

export async function closeActiveRun(
  runId: string,
  organizationId: string,
  patch: Pick<NewTaskRun, 'status' | 'error' | 'filingStatus'> & Partial<Pick<NewTaskRun, 'plan'>>,
  from: readonly TaskRunStatus[] = ACTIVE_RUN_STATUSES,
): Promise<TaskRun | null> {
  const db = getDb()
  const [row] = await db
    .update(taskRuns)
    .set({ ...patch, finishedAt: sql`now()`, updatedAt: new Date() })
    .where(
      and(
        eq(taskRuns.id, runId),
        eq(taskRuns.organizationId, organizationId),
        inArray(taskRuns.status, [...from]),
      ),
    )
    .returning()
  return row ?? null
}

export async function markRunWaiting(runId: string, organizationId: string): Promise<TaskRun | null> {
  const [row] = await getDb()
    .update(taskRuns)
    .set({ status: 'waiting', updatedAt: new Date() })
    .where(
      and(
        eq(taskRuns.id, runId),
        eq(taskRuns.organizationId, organizationId),
        inArray(taskRuns.status, [...TASK_RUN_LIFECYCLE.sourcesOf('ask')]),
      ),
    )
    .returning()
  return row ?? null
}

export async function claimRunsToReconcile(
  checkedBefore: Date,
  limit: number,
): Promise<TaskRun[]> {
  const db = getDb()
  const age = sql`COALESCE(${taskRuns.reconcileCheckedAt}, ${taskRuns.startedAt}, ${taskRuns.createdAt})`
  const due = db
    .select({ id: taskRuns.id })
    .from(taskRuns)
    .where(and(inArray(taskRuns.status, [...RUN_STATUSES_WITH_A_JOB]), lt(age, checkedBefore.toISOString())))
    .orderBy(age)
    .limit(limit)
    .for('update', { skipLocked: true })
  return db
    .update(taskRuns)
    .set({ reconcileCheckedAt: sql`now()` })
    .where(inArray(taskRuns.id, due))
    .returning()
}

export async function claimClosedRunsToHeal(limit: number): Promise<TaskRun[]> {
  const db = getDb()
  const ended = sql`COALESCE(${taskRuns.finishedAt}, ${taskRuns.updatedAt})`
  const due = db
    .select({ id: taskRuns.id })
    .from(taskRuns)
    .where(
      and(
        notInArray(taskRuns.status, [...ACTIVE_RUN_STATUSES]),
        isNotNull(taskRuns.runMessageId),
        sql`(${taskRuns.reconcileCheckedAt} IS NULL OR ${taskRuns.reconcileCheckedAt} < ${ended})`,
      ),
    )
    .orderBy(ended)
    .limit(limit)
    .for('update', { skipLocked: true })
  return db
    .update(taskRuns)
    .set({ reconcileCheckedAt: sql`now()` })
    .where(inArray(taskRuns.id, due))
    .returning()
}

export async function releaseHealClaim(runId: string): Promise<void> {
  await getDb().update(taskRuns).set({ reconcileCheckedAt: null }).where(eq(taskRuns.id, runId))
}

export async function listRejectedReviewsForDefinition(
  definitionId: string,
  organizationId: string,
): Promise<Array<Pick<TaskRun, 'id' | 'reviewReason' | 'reviewedAt' | 'reviewedBy'>>> {
  const db = getDb()
  return db
    .select({
      id: taskRuns.id,
      reviewReason: taskRuns.reviewReason,
      reviewedAt: taskRuns.reviewedAt,
      reviewedBy: taskRuns.reviewedBy,
    })
    .from(taskRuns)
    .where(
      and(
        eq(taskRuns.definitionId, definitionId),
        eq(taskRuns.organizationId, organizationId),
        eq(taskRuns.review, 'rejected'),
        isNotNull(taskRuns.reviewReason),
      ),
    )
    .orderBy(desc(taskRuns.reviewedAt))
    .limit(REJECTED_REVIEWS_CARRIED)
}

export async function findPreviousResult(
  definitionId: string,
  organizationId: string,
  onlyForItsCreator: boolean,
): Promise<{ runAt: Date; report: string } | null> {
  const [row] = await getDb()
    .select({ runAt: taskRuns.createdAt, report: messages.content })
    .from(taskRuns)
    .innerJoin(
      messages,
      and(
        eq(messages.id, sql`coalesce(${taskRuns.resultMessageId}, ${taskRuns.runMessageId})`),
        eq(messages.conversationId, taskRuns.conversationId),
        eq(messages.organizationId, taskRuns.organizationId),
      ),
    )
    .innerJoin(
      conversations,
      and(eq(conversations.id, messages.conversationId), eq(conversations.organizationId, messages.organizationId)),
    )
    .where(
      and(
        eq(taskRuns.definitionId, definitionId),
        eq(taskRuns.organizationId, organizationId),
        eq(taskRuns.status, 'succeeded'),
        sql`${taskRuns.review} IS DISTINCT FROM 'rejected'`,
        sql`btrim(${messages.content}) <> ''`,
        onlyForItsCreator
          ? or(eq(conversations.visibility, 'project'), sql`${taskRuns.plan} -> 'brief' ->> 'scope' = 'me'`)
          : eq(conversations.visibility, 'project'),
        isNull(conversations.deletedAt),
        conversationOpenToProjectReaders(),
      ),
    )
    .orderBy(desc(taskRuns.createdAt))
    .limit(1)
  return row ?? null
}
