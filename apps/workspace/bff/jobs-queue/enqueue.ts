import 'server-only'
import { afterCommit } from '@/lib/db/after-commit'
import type { DbExecutor } from '@/lib/db/executor'
import { registerShutdownHook } from '@/lib/shutdown-hooks'
import { BFF_JOB_PRIORITY, type BffJobKind, type BffJobPriority } from './types'
import { insertJob, insertJobIfAbsent } from './repository'
import { priorityName } from './task'
import { triggerBffJob } from './orchestrator'

export interface EnqueuedJob {
  jobId: string
}

export async function enqueueJob(
  input: {
    kind: BffJobKind
    organizationId: string
    payload: Record<string, unknown>
    priority?: BffJobPriority
    jobId?: string
    notBefore?: Date
  },
  executor?: DbExecutor
): Promise<EnqueuedJob> {
  const priority = input.priority ?? BFF_JOB_PRIORITY.bulk
  const jobId = await insertJob(
    {
      kind: input.kind,
      organizationId: input.organizationId,
      priority,
      payload: input.payload,
      jobId: input.jobId,
      notBefore: input.notBefore,
    },
    executor
  )
  afterCommit(executor, () => startRun({ jobId, kind: input.kind, organizationId: input.organizationId, priority, notBefore: input.notBefore }))
  return { jobId }
}

export async function enqueueJobIfAbsent(
  input: {
    kind: BffJobKind
    organizationId: string
    payload: Record<string, unknown>
    jobId: string
    priority?: BffJobPriority
    notBefore?: Date
  },
  executor?: DbExecutor
): Promise<boolean> {
  const priority = input.priority ?? BFF_JOB_PRIORITY.bulk
  const added = await insertJobIfAbsent({ ...input, priority }, executor)
  if (added) {
    const { jobId, kind, organizationId, notBefore } = input
    afterCommit(executor, () => startRun({ jobId, kind, organizationId, priority, notBefore }))
  }
  return added
}

const starting = new Set<Promise<void>>()
let heldAtShutdown = false

export async function startsSettled(): Promise<void> {
  await Promise.all(starting)
}

function startRun(job: { jobId: string; kind: BffJobKind; organizationId: string; priority: BffJobPriority; notBefore?: Date }): void {
  if (!heldAtShutdown) registerShutdownHook(startsSettled)
  heldAtShutdown = true
  const run = { job_id: job.jobId, kind: job.kind, organization_id: job.organizationId, priority: priorityName(job.priority), generation: 0 }
  const start = Promise.resolve()
    .then(() => triggerBffJob(run, job.notBefore ? { notBefore: job.notBefore } : {}))
    .catch((error: unknown) => {
      console.warn(`[jobs] ${job.kind} ${job.jobId} is stored but its run did not start; the dispatch sweep will start it:`, error)
    })
    .finally(() => starting.delete(start))
  starting.add(start)
}
