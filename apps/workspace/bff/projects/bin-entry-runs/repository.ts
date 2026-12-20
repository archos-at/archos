import 'server-only'
import { and, eq, inArray, lt, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { bffJobQueue } from '@/lib/db/schema/bff-job-queue'
import { binEntryRuns, type BinEntryRun } from '@/lib/db/schema/bin-entry-runs'
import { withTenant } from '@/lib/db/tenant-context'
import { BIN_ENTRY_RUN_LIFECYCLE, type BinEntryRunStatus } from './types'

export type NewBinEntryRun = Pick<
  typeof binEntryRuns.$inferInsert,
  'organizationId' | 'scope' | 'projectId' | 'requestedBy' | 'kind' | 'status' | 'entryIds' | 'refusals' | 'jobId'
>

export type BinEntryRunPatch = Partial<Pick<BinEntryRun, 'status' | 'cursor' | 'doneIds' | 'refusals' | 'finishedAt'>>

export async function insertBinEntryRun(run: NewBinEntryRun): Promise<BinEntryRun> {
  const [row] = await withTenant({ organizationId: run.organizationId }, () => getDb().insert(binEntryRuns).values(run).returning())
  return row
}

export async function findBinEntryRun(organizationId: string, runId: string): Promise<BinEntryRun | null> {
  const [row] = await withTenant({ organizationId }, () =>
    getDb()
      .select()
      .from(binEntryRuns)
      .where(and(eq(binEntryRuns.organizationId, organizationId), eq(binEntryRuns.id, runId)))
      .limit(1)
  )
  return row ?? null
}

export async function updateBinEntryRun(
  organizationId: string,
  runId: string,
  from: readonly BinEntryRunStatus[],
  patch: BinEntryRunPatch,
  expected: { cursor?: number } = {}
): Promise<BinEntryRun | null> {
  const [row] = await withTenant({ organizationId }, () =>
    getDb()
      .update(binEntryRuns)
      .set({ ...patch, updatedAt: sql`now()` })
      .where(
        and(
          eq(binEntryRuns.organizationId, organizationId),
          eq(binEntryRuns.id, runId),
          inArray(binEntryRuns.status, [...from]),
          expected.cursor === undefined ? undefined : eq(binEntryRuns.cursor, expected.cursor)
        )
      )
      .returning()
  )
  return row ?? null
}

export const BIN_ENTRY_RUN_STALL_MS = 2 * 60 * 1000

export async function failStalledBinEntryRun(organizationId: string, runId: string): Promise<BinEntryRun | null> {
  const [row] = await withTenant({ organizationId }, () =>
    getDb()
      .update(binEntryRuns)
      .set({ status: 'failed', finishedAt: sql`now()`, updatedAt: sql`now()` })
      .where(
        and(
          eq(binEntryRuns.organizationId, organizationId),
          eq(binEntryRuns.id, runId),
          inArray(binEntryRuns.status, [...BIN_ENTRY_RUN_LIFECYCLE.sourcesOf('fail')]),
          lt(binEntryRuns.updatedAt, sql`now() - make_interval(secs => ${BIN_ENTRY_RUN_STALL_MS / 1000})`),
          sql`NOT EXISTS (
            SELECT 1 FROM ${bffJobQueue}
            WHERE ${bffJobQueue.jobId} = ${binEntryRuns.jobId}
              AND ${bffJobQueue.lane} = ${organizationId}
              AND ${bffJobQueue.status} IN ('queued', 'claimed')
          )`
        )
      )
      .returning()
  )
  return row ?? null
}
