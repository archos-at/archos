import { Worker } from 'node:worker_threads'
import { totalmem } from 'node:os'
import { isToolErrorCode } from '../tools/errors.ts'
import { type Handler, isHelper, markedAs, type Role, type Task, type Told } from './role.ts'

const NOT_A_HELPER = 64
const MOST_MEMORY = Math.min(1_600_000_000, totalmem() / 2)
const LOOK_AT_MEMORY_MS = 100

const handlersOf: Record<Role, () => Promise<Record<string, Handler>>> = {
  look: async () => (await import('../tools/look.ts')).handlers,
  extract: async () => ({ extract: (await import('../text/extract.ts')).extract }),
}

/** A document can make its reader ask for all the memory there is, in one go. Only a second thread still sees that. */
function guardMemory(): void {
  const watch = `const { memoryUsage, kill, pid } = process
setInterval(() => { if (memoryUsage.rss() > ${MOST_MEMORY}) kill(pid, 'SIGKILL') }, ${LOOK_AT_MEMORY_MS})`
  new Worker(watch, { eval: true }).unref()
}

export { isHelper }

/**
 * What a process does that carries the marker, instead of anything else. Without a known role, or
 * without a parent that listens, it ends at once. It never starts a process itself.
 */
export function runHelper(): void {
  const role = markedAs() as Role
  const tell = process.send?.bind(process) as ((told: Told) => boolean) | undefined
  if (!Object.hasOwn(handlersOf, role) || !tell || !process.connected) process.exit(NOT_A_HELPER)
  process.on('disconnect', () => process.exit(0))
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, () => {})
  if (role === 'extract') guardMemory()
  const loading = handlersOf[role]()
  process.on('message', async ({ id, name, args }: Task) => {
    try {
      const handler = (await loading)[name]
      if (!handler) throw new Error(`no task “${name}”`)
      tell({ id, result: await handler(args as never, (phase) => void tell({ id, phase })) })
    } catch (error) {
      const { code, message } = error as { code?: unknown; message: string }
      tell({ id, error: { code: isToolErrorCode(code) ? code : 'internal', message, expected: isToolErrorCode(code) } })
    }
  })
  process.on('unhandledRejection', () => {})
  tell({ ready: true })
}
