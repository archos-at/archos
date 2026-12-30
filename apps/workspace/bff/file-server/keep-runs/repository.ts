import 'server-only'
import { and, desc, eq, inArray, lt, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { fileServerKeepRuns, type FileServerKeepRun } from '@/lib/db/schema/file-server-keep-runs'
import { withTenant } from '@/lib/db/tenant-context'
import { runStore } from '@/lib/projects/run-store'
import { KEEP_RUN_LIFECYCLE } from './types'

export const { insertRun: insertKeepRun, findRun: findKeepRun, updateRun: updateKeepRun, failStalledRun: failStalledKeepRun } = runStore(fileServerKeepRuns, KEEP_RUN_LIFECYCLE)

const SHOWN_AT_MOST = 5
const KEPT_DAYS = 7
const ENDED = ['copied', 'stopped', 'failed'] as const

interface Owner {
  organizationId: string
  projectId: string
  userId: string
}

const ownIn = ({ organizationId, projectId, userId }: Owner) =>
  and(eq(fileServerKeepRuns.organizationId, organizationId), eq(fileServerKeepRuns.projectId, projectId), eq(fileServerKeepRuns.requestedBy, userId))

export const ownKeepRuns = (owner: Owner): Promise<FileServerKeepRun[]> =>
  withTenant({ organizationId: owner.organizationId }, () => getDb().select().from(fileServerKeepRuns).where(ownIn(owner)).orderBy(desc(fileServerKeepRuns.createdAt)).limit(SHOWN_AT_MOST))

export async function forgetKeepRun(owner: Owner, runId: string): Promise<boolean> {
  const gone = await withTenant({ organizationId: owner.organizationId }, () =>
    getDb()
      .delete(fileServerKeepRuns)
      .where(and(ownIn(owner), eq(fileServerKeepRuns.id, runId), inArray(fileServerKeepRuns.status, [...ENDED])))
      .returning({ id: fileServerKeepRuns.id })
  )
  return gone.length > 0
}

/** Runs inside the platform sweep, over every office. What each run copied stands in its list by name. */
export const forgetOldKeepRuns = (): Promise<unknown> =>
  getDb()
    .delete(fileServerKeepRuns)
    .where(and(inArray(fileServerKeepRuns.status, [...ENDED]), lt(fileServerKeepRuns.updatedAt, sql`now() - make_interval(days => ${KEPT_DAYS})`)))
