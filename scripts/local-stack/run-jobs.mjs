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
const { listJobsToDispatch, releaseJobs } = await app('jobs-queue/repository.ts')
const { priorityName, sliceTimeoutMs, staleSeconds } = await app('jobs-queue/task.ts')
const { withPlatformAccess } = await app('db/tenant-context.ts')
const { getDb } = await app('db/index.ts')
const { bffJobQueue } = await app('db/schema/bff-job-queue.ts')

/** This is the only runner on its database, so whatever is claimed when it starts belongs to one that is gone. */
const takeBackWhatTheLastRunnerHeld = () =>
  withPlatformAccess('run-jobs: the jobs the last runner held', async () => {
    const jobs = await getDb().select({ jobId: bffJobQueue.jobId, holder: bffJobQueue.claimedBy, status: bffJobQueue.status }).from(bffJobQueue)
    return releaseJobs(jobs.filter(({ status }) => status === 'claimed'))
  })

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

console.log('run-jobs: works the jobs the app queues, in place of the production worker (local stack only)')
const told = (what) => (error) => (console.error(`run-jobs: ${what}:`, error?.cause ?? error), null)
for (let back = null; back === null; ) {
  back = await takeBackWhatTheLastRunnerHeld().catch(told('could not look for left-over jobs, trying again'))
  if (back === null) await Bun.sleep(LOOK_EVERY_MS)
  else if (back > 0) console.log(`run-jobs: ${back} job(s) of the last runner are queued again`)
}
while (true) {
  const due = (await waiting().catch(told('the queue does not answer'))) ?? []
  await Promise.all(due.map(run))
  if (due.length === 0) await Bun.sleep(LOOK_EVERY_MS)
}
