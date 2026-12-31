import 'server-only'
import { and, eq, inArray, isNull, or, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { withPlatformAccess } from '@/lib/db/tenant-context'
import { taskDefinitions, type StartingRun, type TaskDefinition } from '@/lib/db/schema/task-model'
import { atInstant } from '@/lib/db/predicates'

export interface DueAdvance {
  nextRunAt: Date | null
  enabled: boolean
  fire: boolean
}

/** Takes the due time for `starting`. An earlier start that is not settled yet goes first: the due time stays. */
export async function advanceDueDefinition(
  definitionId: string,
  organizationId: string,
  dueAt: Date,
  advance: (definition: TaskDefinition) => DueAdvance,
  starting: (definition: TaskDefinition) => StartingRun,
): Promise<{ definition: TaskDefinition; fire: boolean } | null> {
  const db = getDb()
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(taskDefinitions)
      .where(
        and(
          eq(taskDefinitions.id, definitionId),
          eq(taskDefinitions.organizationId, organizationId),
          eq(taskDefinitions.enabled, true),
          atInstant(taskDefinitions.nextRunAt, dueAt),
          isNull(taskDefinitions.startingRun),
        ),
      )
      .limit(1)
      .for('update')
    if (!row) return null
    const step = advance(row)
    const [updated] = await tx
      .update(taskDefinitions)
      .set({ nextRunAt: step.nextRunAt, enabled: step.enabled, startingRun: step.fire ? starting(row) : null })
      .where(eq(taskDefinitions.id, row.id))
      .returning()
    return { definition: updated, fire: step.fire }
  })
}

/** Null when it was paused, changed or taken meanwhile: then that holds, and nothing waits. */
export async function postponeDefinition(taken: Pick<TaskDefinition, 'id' | 'organizationId' | 'nextRunAt'>, until: Date): Promise<TaskDefinition | null> {
  const [row] = await getDb()
    .update(taskDefinitions)
    .set({ nextRunAt: until, startingRun: null })
    .where(
      and(
        eq(taskDefinitions.id, taken.id),
        eq(taskDefinitions.organizationId, taken.organizationId),
        eq(taskDefinitions.enabled, true),
        taken.nextRunAt ? atInstant(taskDefinitions.nextRunAt, taken.nextRunAt) : isNull(taskDefinitions.nextRunAt),
      ),
    )
    .returning()
  return row ?? null
}

const startingAs = ({ runId, takenAt }: Pick<StartingRun, 'runId' | 'takenAt'>) =>
  and(sql`${taskDefinitions.startingRun} ->> 'runId' = ${runId}`, sql`${taskDefinitions.startingRun} ->> 'takenAt' = ${takenAt}`)

const takenAgainAt = (now: Date) => sql`${taskDefinitions.startingRun} || ${JSON.stringify({ takenAt: now.toISOString() })}::jsonb`

export async function dropStart(definition: Pick<TaskDefinition, 'id' | 'organizationId'>, runId: string): Promise<void> {
  await getDb()
    .update(taskDefinitions)
    .set({ startingRun: null })
    .where(
      and(
        eq(taskDefinitions.id, definition.id),
        eq(taskDefinitions.organizationId, definition.organizationId),
        sql`${taskDefinitions.startingRun} ->> 'runId' = ${runId}`,
      ),
    )
}

/** Given to one caller for each time it was taken, so that two never finish the same start side by side. */
export async function retakeStart(
  definitionId: string,
  organizationId: string,
  start: Pick<StartingRun, 'runId' | 'takenAt'>,
  now: Date,
): Promise<TaskDefinition | null> {
  const [row] = await getDb()
    .update(taskDefinitions)
    .set({ startingRun: takenAgainAt(now) })
    .where(and(eq(taskDefinitions.id, definitionId), eq(taskDefinitions.organizationId, organizationId), startingAs(start)))
    .returning()
  return row ?? null
}

export function claimStartsCutShort(takenBefore: Date, now: Date, limit: number): Promise<TaskDefinition[]> {
  return withPlatformAccess('schedule repair: claim the starts whose worker ended before it recorded a run', () => {
    const cutShort = sql`(${taskDefinitions.startingRun} ->> 'takenAt')::timestamptz < ${takenBefore.toISOString()}::timestamptz`
    const oldest = getDb().select({ id: taskDefinitions.id }).from(taskDefinitions).where(cutShort).limit(limit).for('update', { skipLocked: true })
    return getDb()
      .update(taskDefinitions)
      .set({ startingRun: takenAgainAt(now) })
      .where(inArray(taskDefinitions.id, oldest))
      .returning()
  })
}

export async function setScheduledRunId(
  definitionId: string,
  organizationId: string,
  scheduledRunId: string | null,
): Promise<void> {
  const db = getDb()
  await db
    .update(taskDefinitions)
    .set({ scheduledRunId })
    .where(and(eq(taskDefinitions.id, definitionId), eq(taskDefinitions.organizationId, organizationId)))
}

export function findDefinitionsToRepair(graceMinutes: number, limit: number): Promise<TaskDefinition[]> {
  return withPlatformAccess('schedule repair: find the definitions that are overdue or have no scheduled run', () =>
    getDb()
      .select()
      .from(taskDefinitions)
      .where(
        and(
          eq(taskDefinitions.enabled, true),
          sql`${taskDefinitions.nextRunAt} IS NOT NULL`,
          or(
            isNull(taskDefinitions.scheduledRunId),
            sql`${taskDefinitions.nextRunAt} < now() - make_interval(mins => ${graceMinutes})`,
          ),
        ),
      )
      .orderBy(taskDefinitions.nextRunAt)
      .limit(limit),
  )
}
