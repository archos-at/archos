import path from 'node:path'
import { plugin } from 'bun'

const LOOK_EVERY_MS = 500
const AT_ONCE = 2

plugin({
  name: 'server-only-outside-next',
  setup: (build) => build.module('server-only', () => ({ exports: {}, loader: 'object' })),
})
const app = (file) => import(path.resolve('bff', file))
const { runBffJobTask } = await app('jobs-queue/task-run.ts')
const { listJobsToDispatch } = await app('jobs-queue/repository.ts')
const { priorityName, staleSeconds } = await app('jobs-queue/task.ts')
const { withPlatformAccess } = await app('db/tenant-context.ts')

const waiting = () =>
  withPlatformAccess('run-jobs: the jobs that are due', () =>
    listJobsToDispatch({ graceSeconds: 0, staleSeconds: staleSeconds(), limit: AT_ONCE })
  )

/** The next slice stays queued in the table, where the next look finds it. */
const runs = { trigger: async () => {} }

async function run({ jobId, kind, lane, priority, claimedAt }) {
  const job = { job_id: jobId, kind, organization_id: lane, priority: priorityName(priority), generation: claimedAt?.getTime() ?? 0 }
  const outcome = await runBffJobTask(job, { run: crypto.randomUUID(), retryCount: 0 }, runs).then(
    (done) => done.outcome,
    (error) => `failed: ${error?.cause ?? error}`
  )
  console.log(`${new Date().toISOString()} ${kind} ${jobId} ${outcome}`)
}

let stopping = false
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => (stopping = true))
console.log('run-jobs: works the jobs the app queues, in place of the production worker (local stack only)')
while (!stopping) {
  const due = await waiting().catch((error) => (console.error('run-jobs: the queue does not answer:', error?.cause ?? error), []))
  await Promise.all(due.map(run))
  if (due.length === 0) await Bun.sleep(LOOK_EVERY_MS)
}
process.exit(0)
