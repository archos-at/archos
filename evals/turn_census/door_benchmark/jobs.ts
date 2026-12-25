import { readFileSync } from 'node:fs'
import { plugin } from 'bun'
import type { BffJobRuns, BffJobTaskInput } from '../../../apps/workspace/bff/jobs-queue/task'

plugin({
  name: 'server-only-outside-next',
  setup: (build) => build.module('server-only', () => ({ exports: {}, loader: 'object' })),
})
const { runBffJobTask } = await import('../../../apps/workspace/bff/jobs-queue/task-run')

const waiting: BffJobTaskInput[] = readFileSync(0, 'utf8')
  .split('\n')
  .filter(Boolean)
  .map((line) => JSON.parse(line))

const runs = {
  trigger: async (next: BffJobTaskInput) => {
    waiting.push(next)
  },
} as BffJobRuns

const outcomes: Record<string, number> = {}
for (let job = waiting.shift(); job; job = waiting.shift()) {
  const { kind, job_id } = job
  const outcome = await runBffJobTask(job, { run: `door-${job_id}`, retryCount: 0 }, runs)
    .then((output) => output.outcome)
    .catch((error: unknown) => `failed: ${error}`)
  outcomes[`${kind} ${outcome}`] = (outcomes[`${kind} ${outcome}`] ?? 0) + 1
}
console.error(outcomes)
process.exit(0)
