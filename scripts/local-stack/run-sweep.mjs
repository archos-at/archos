import path from 'node:path'
import { plugin } from 'bun'

const FOLLOW_UPS_MS = 3000

plugin({
  name: 'server-only-outside-next',
  setup: (build) => build.module('server-only', () => ({ exports: {}, loader: 'object' })),
})

const { schedulingTasks } = await import(path.resolve('bff/scheduling/tasks.ts'))

const sweeps = schedulingTasks({ task: (declared) => declared }).filter((task) => task.on?.cron)
const asked = process.argv[2]
const sweep = sweeps.find(({ name }) => name === asked)
if (!sweep) {
  console.error(`run-sweep: ${asked ? `no sweep "${asked}"` : 'name a sweep'}; known: ${sweeps.map(({ name }) => name).join(', ')}`)
  process.exit(2)
}

await sweep.fn({})
await Bun.sleep(FOLLOW_UPS_MS)
console.error(`run-sweep: ${sweep.name} ran once`)
process.exit(0)
