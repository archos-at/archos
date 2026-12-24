import path from 'node:path'
import { plugin } from 'bun'

const LOOK_EVERY_MS = 500
const AT_ONCE = 2
const CLAIMS_LAND_WITHIN_MS = 250

plugin({
  name: 'server-only-outside-next',
  setup: (build) => build.module('server-only', () => ({ exports: {}, loader: 'object' })),
})
const app = (file) => import(path.resolve('bff', file))
const { releaseInFlightJobs, runBffJobTask } = await app('jobs-queue/task-run.ts')
const { listJobsToDispatch } = await app('jobs-queue/repository.ts')
const { priorityName, sliceTimeoutMs, staleSeconds } = await app('jobs-queue/task.ts')
const { withPlatformAccess } = await app('db/tenant-context.ts')

const waiting = () =>
  withPlatformAccess('run-jobs: the jobs that are due', () =>
    listJobsToDispatch({ graceSeconds: 0, staleSeconds: staleSeconds(), limit: AT_ONCE })
  )

/** The next slice stays queued in the table, where the next look finds it. */
const runs = { trigger: async () => {} }

const cutOff = (signal) =>
  new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error(`no end after ${sliceTimeoutMs()} ms`)), { once: true }))

async function run({ jobId, kind, lane, priority, claimedAt }) {
  const job = { job_id: jobId, kind, organization_id: lane, priority: priorityName(priority), generation: claimedAt?.getTime() ?? 0 }
  const signal = AbortSignal.timeout(sliceTimeoutMs())
  const outcome = await Promise.race([runBffJobTask(job, { run: crypto.randomUUID(), retryCount: 0, signal }, runs), cutOff(signal)]).then(
    (done) => done.outcome,
    (error) => `failed: ${error?.cause ?? error}`
  )
  console.log(`${new Date().toISOString()} ${kind} ${jobId} ${outcome}`)
}

let stopping = false
async function stop() {
  stopping = true
  await Bun.sleep(CLAIMS_LAND_WITHIN_MS)
  await releaseInFlightJobs()
  process.exit(0)
}
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, stop)
console.log('run-jobs: works the jobs the app queues, in place of the production worker (local stack only)')
while (!stopping) {
  const due = await waiting().catch((error) => (console.error('run-jobs: the queue does not answer:', error?.cause ?? error), []))
  if (!stopping) await Promise.all(due.map(run))
  if (due.length === 0) await Bun.sleep(LOOK_EVERY_MS)
}
