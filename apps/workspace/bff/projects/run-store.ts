import 'server-only'
import { and, eq, inArray, lt, sql } from 'drizzle-orm'
import type { AnyPgColumn, PgTable } from 'drizzle-orm/pg-core'
import { getDb } from '@/lib/db'
import { bffJobQueue } from '@/lib/db/schema/bff-job-queue'
import { withTenant } from '@/lib/db/tenant-context'

type RunTable = PgTable & Record<'id' | 'organizationId' | 'status' | 'jobId' | 'updatedAt', AnyPgColumn>

type StatusOf<Run> = Run extends { status: infer Status } ? Status : never

type CursorsOf<Run> = Partial<Record<Extract<keyof Run, 'cursor' | `${string}Cursor`>, number>>

export type RunPatch<Run> = Partial<Omit<Run, 'id' | 'organizationId' | 'requestedBy' | 'createdAt' | 'updatedAt'>>

export interface RunStore<Run, NewRun> {
  insertRun(run: NewRun): Promise<Run>
  findRun(organizationId: string, runId: string): Promise<Run | null>
  updateRun(
    organizationId: string,
    runId: string,
    from: readonly StatusOf<Run>[],
    patch: RunPatch<Run>,
    expected?: CursorsOf<Run>
  ): Promise<Run | null>
  failStalledRun(organizationId: string, runId: string): Promise<Run | null>
}

const RUN_STALL_SECONDS = 2 * 60

export function runStore<Table extends RunTable>(
  table: Table,
  lifecycle: { sourcesOf(event: 'fail'): readonly string[] }
): RunStore<Table['$inferSelect'], Table['$inferInsert'] & { organizationId: string }> {
  type Run = Table['$inferSelect']
  const runs: RunTable = table
  const columns = runs as unknown as Record<string, AnyPgColumn>
  const oneRun = (organizationId: string, runId: string) => and(eq(runs.organizationId, organizationId), eq(runs.id, runId))
  const firstOf = (rows: readonly unknown[]) => (rows[0] as Run | undefined) ?? null

  return {
    async insertRun(run) {
      const [row] = await withTenant({ organizationId: run.organizationId }, () => getDb().insert(runs).values(run).returning())
      return row as Run
    },
    async findRun(organizationId, runId) {
      return firstOf(
        await withTenant({ organizationId }, () => getDb().select().from(runs).where(oneRun(organizationId, runId)).limit(1))
      )
    },
    async updateRun(organizationId, runId, from, patch, expected = {}) {
      const atCursors = Object.entries(expected).map(([cursor, value]) => eq(columns[cursor], value))
      return firstOf(
        await withTenant({ organizationId }, () =>
          getDb()
            .update(runs)
            .set({ ...patch, updatedAt: sql`now()` })
            .where(and(oneRun(organizationId, runId), inArray(runs.status, [...from]), ...atCursors))
            .returning()
        )
      )
    },
    async failStalledRun(organizationId, runId) {
      return firstOf(
        await withTenant({ organizationId }, () =>
          getDb()
            .update(runs)
            .set({ status: 'failed', finishedAt: sql`now()`, updatedAt: sql`now()` })
            .where(
              and(
                oneRun(organizationId, runId),
                inArray(runs.status, [...lifecycle.sourcesOf('fail')]),
                lt(runs.updatedAt, sql`now() - make_interval(secs => ${RUN_STALL_SECONDS})`),
                sql`NOT EXISTS (
                  SELECT 1 FROM ${bffJobQueue}
                  WHERE ${bffJobQueue.jobId} = ${runs.jobId}
                    AND ${bffJobQueue.lane} = ${organizationId}
                    AND ${bffJobQueue.status} IN ('queued', 'claimed')
                )`
              )
            )
            .returning()
        )
      )
    },
  }
}
