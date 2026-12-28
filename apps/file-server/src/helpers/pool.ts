import { type ChildProcess, spawn } from 'node:child_process'
import { constants, setPriority } from 'node:os'
import { dirname, join } from 'node:path'
import { isSea } from 'node:sea'
import { fileURLToPath } from 'node:url'
import { ToolError, type ToolErrorCode } from '../tools/errors.ts'
import { HELPER_MARK, isHelper, type Role, type Told } from './role.ts'

/** Over everything this process ever has at the same time. */
export const MOST_HELPERS = 8
const IDLE_MS = 60_000
const START_MS = 30_000
const FAILED_STARTS = 5
const PAUSE_AFTER_FAILED_STARTS_MS = 60_000

/** The helper died of what it was given. */
export class HelperDied extends Error {}
/** The helper said nothing for too long and was ended. */
export class HelperSilent extends Error {
  readonly phase: string | null

  constructor(phase: string | null) {
    super(`silent while ${phase ?? 'starting'}`)
    this.phase = phase
  }
}

const living = new Set<ChildProcess>()
const pools = new Set<HelperPool>()

function whatToRun(): string[] {
  if (isSea()) return []
  const here = fileURLToPath(import.meta.url)
  return [here.endsWith('.ts') ? join(dirname(here), 'main.ts') : here]
}

function startProcess(role: Role): ChildProcess {
  if (isHelper()) throw new Error('A helper starts no helper.')
  if (living.size >= MOST_HELPERS) throw new Error('There are as many helpers as there may be.')
  const { NODE_OPTIONS: _, ...env } = process.env
  const child = spawn(process.execPath, whatToRun(), { env: { ...env, [HELPER_MARK]: role }, stdio: ['ignore', 'ignore', 'ignore', 'ipc'], serialization: 'advanced', windowsHide: true })
  living.add(child)
  return child
}

export interface TaskOptions {
  signal?: AbortSignal
  /** The helper is ended when it gave no sign of life for this long. */
  silentMs: number
  /** Before others that wait. */
  first?: boolean
  /** A helper has taken it up. */
  onBegin?: () => void
}

interface Waiting extends TaskOptions {
  name: string
  args: unknown
  resolve: (result: unknown) => void
  reject: (error: unknown) => void
  leave: () => void
}

interface Helper {
  child: ChildProcess
  task: Waiting | null
  phase: string | null
  timer: NodeJS.Timeout | undefined
  ended: unknown
}

/** Processes of one role, started when there is work and ended when there is none. Each does one task at a time and may be killed at it. */
export class HelperPool {
  readonly #role: Role
  readonly #most: number
  readonly #low: boolean
  readonly #helpers = new Set<Helper>()
  #waiting: Waiting[] = []
  #failedStarts = 0
  #pausedUntil = 0
  #ids = 0
  #stopped = false

  constructor(role: Role, { most, low = false }: { most: number; low?: boolean }) {
    this.#role = role
    this.#most = most
    this.#low = low
    pools.add(this)
  }

  get busy(): number {
    return this.#waiting.length + [...this.#helpers].filter(({ task }) => task).length
  }

  run<Result>(name: string, args: unknown, options: TaskOptions): Promise<Result> {
    return new Promise<unknown>((resolve, reject) => {
      if (this.#stopped) return reject(new ToolError('internal', 'The program is ending.'))
      if (options.signal?.aborted) return reject(options.signal.reason)
      const task: Waiting = { name, args, ...options, resolve, reject, leave: () => {} }
      const abort = (): void => this.#abandon(task)
      options.signal?.addEventListener('abort', abort, { once: true })
      task.leave = () => options.signal?.removeEventListener('abort', abort)
      if (options.first) this.#waiting.unshift(task)
      else this.#waiting.push(task)
      this.pump()
    }) as Promise<Result>
  }

  pump(): void {
    while (this.#waiting.length > 0 && !this.#stopped) {
      const free = [...this.#helpers].find(({ task, ended }) => !task && ended === undefined)
      if (free) this.#give(free, this.#waiting.shift() as Waiting)
      else if (this.#helpers.size >= this.#most) return
      else if (living.size >= MOST_HELPERS) {
        // One that rests in another pool makes room; its end calls this again.
        for (const pool of pools) if (pool !== this && pool.#endOneResting()) return
        return
      } else if (!this.#start()) return
    }
  }

  async stop(): Promise<void> {
    this.#stopped = true
    pools.delete(this)
    const waiting = this.#waiting
    this.#waiting = []
    for (const task of waiting) this.#settle(task, () => task.reject(new ToolError('internal', 'The program is ending.')))
    await Promise.all(
      [...this.#helpers].map((helper) => new Promise<void>((resolve) => {
        const patience = setTimeout(resolve, 3000)
        helper.child.ref()
        helper.child.once('exit', () => {
          clearTimeout(patience)
          resolve()
        })
        this.#end(helper, new ToolError('internal', 'The program is ending.'))
      })),
    )
  }

  #start(): boolean {
    if (Date.now() < this.#pausedUntil) {
      this.#refuseWaiting()
      return false
    }
    let child: ChildProcess
    try {
      child = startProcess(this.#role)
    } catch {
      this.#startFailed()
      return false
    }
    const helper: Helper = { child, task: null, phase: null, timer: undefined, ended: undefined }
    let ready = false
    this.#helpers.add(helper)
    child.on('message', (told: Told) => {
      if ('ready' in told) {
        ready = true
        this.#failedStarts = 0
        if (helper.task) this.#watch(helper, helper.task.silentMs)
      } else this.#hear(helper, told)
    })
    const gone = (): void => {
      if (!this.#helpers.delete(helper)) return
      living.delete(child)
      clearTimeout(helper.timer)
      const { task } = helper
      if (task) this.#settle(task, () => task.reject(helper.ended ?? new HelperDied(`ended while ${helper.phase ?? 'at work'}`)))
      if (!ready && helper.ended === undefined) this.#startFailed()
      for (const pool of pools) pool.pump()
    }
    child.on('exit', gone)
    child.on('error', gone)
    if (this.#low && child.pid) {
      try {
        setPriority(child.pid, constants.priority.PRIORITY_LOW)
      } catch {
        // It then works beside the others at their pace.
      }
    }
    return true
  }

  #startFailed(): void {
    this.#failedStarts += 1
    if (this.#failedStarts < FAILED_STARTS) return
    this.#failedStarts = 0
    this.#pausedUntil = Date.now() + PAUSE_AFTER_FAILED_STARTS_MS
    this.#refuseWaiting()
  }

  #refuseWaiting(): void {
    const waiting = this.#waiting
    this.#waiting = []
    for (const task of waiting) this.#settle(task, () => task.reject(new ToolError('internal', 'The program cannot start what reads the files. Ask again in a minute.')))
  }

  #give(helper: Helper, task: Waiting): void {
    helper.task = task
    helper.phase = null
    this.#ids += 1
    helper.child.ref()
    helper.child.channel?.ref()
    helper.child.send({ id: this.#ids, name: task.name, args: task.args }, (error) => {
      if (error) this.#end(helper, new HelperDied('not reachable'))
    })
    task.onBegin?.()
    this.#watch(helper, Math.max(START_MS, task.silentMs))
  }

  #watch(helper: Helper, silentMs: number): void {
    clearTimeout(helper.timer)
    helper.timer = setTimeout(() => this.#end(helper, new HelperSilent(helper.phase)), silentMs)
  }

  #hear(helper: Helper, told: Exclude<Told, { ready: true }>): void {
    const { task } = helper
    if (!task) return
    if ('phase' in told) {
      helper.phase = told.phase
      this.#watch(helper, task.silentMs)
      return
    }
    helper.task = null
    clearTimeout(helper.timer)
    helper.timer = setTimeout(() => this.#end(helper, 'idle'), IDLE_MS).unref()
    helper.child.unref()
    helper.child.channel?.unref()
    this.#settle(task, () => {
      if ('result' in told) task.resolve(told.result)
      else task.reject(told.error.expected ? new ToolError(told.error.code as ToolErrorCode, told.error.message) : new Error(told.error.message))
    })
    this.pump()
  }

  #abandon(task: Waiting): void {
    const place = this.#waiting.indexOf(task)
    if (place >= 0) this.#waiting.splice(place, 1)
    else for (const helper of this.#helpers) if (helper.task === task) this.#end(helper, task.signal?.reason)
    this.#settle(task, () => task.reject(task.signal?.reason))
  }

  #settle(task: Waiting, how: () => void): void {
    task.leave()
    how()
  }

  #end(helper: Helper, why: unknown): void {
    if (helper.ended !== undefined) return
    helper.ended = why ?? new HelperDied('ended')
    clearTimeout(helper.timer)
    helper.child.kill('SIGKILL')
  }

  #endOneResting(): boolean {
    for (const helper of this.#helpers) {
      if (helper.task || helper.ended !== undefined) continue
      this.#end(helper, 'room for another')
      return true
    }
    return false
  }
}
