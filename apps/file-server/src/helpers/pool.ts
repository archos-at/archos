import { type ChildProcess, spawn } from 'node:child_process'
import { constants, setPriority } from 'node:os'
import { dirname, join } from 'node:path'
import { isSea } from 'node:sea'
import { fileURLToPath } from 'node:url'
import { ToolError, type ToolErrorCode } from '../tools/errors.ts'
import { HELPER_MARK, isHelper, type Role, type Told } from './role.ts'

export const MOST_HELPERS = 10
const IDLE_MS = 60_000
const START_MS = 30_000
const FAILED_STARTS = 5
const PAUSE_AFTER_FAILED_STARTS_MS = 60_000

export class HelperDied extends Error {}
export class HelperSilent extends Error {
  readonly phase: string | null

  constructor(phase: string | null) {
    super(`silent while ${phase ?? 'starting'}`)
    this.phase = phase
  }
}

/** Of the memory for objects; a whole archive of files fits into it. The built program is given the same in build/bundle.mjs. */
export const MOST_OBJECTS_MB = 1024

const living = new Set<ChildProcess>()
const pools = new Set<HelperPool>()

function whatToRun(): string[] {
  if (isSea()) return []
  const here = fileURLToPath(import.meta.url)
  return [`--max-old-space-size=${MOST_OBJECTS_MB}`, here.endsWith('.ts') ? join(dirname(here), 'main.ts') : here]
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
  silentMs: number
  first?: boolean
  /** What the task depends on, such as a disk: all that hang on the same one leave a helper for the others. */
  group?: string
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

  #nextTask(): Waiting | undefined {
    const most = Math.max(1, this.#most - 1)
    const held = (group: string): number => [...this.#helpers].filter(({ task }) => task?.group === group).length
    return this.#waiting.find(({ group }) => group === undefined || held(group) < most)
  }

  pump(): void {
    while (!this.#stopped) {
      const task = this.#nextTask()
      if (!task) return
      const free = [...this.#helpers].find((helper) => !helper.task && helper.ended === undefined)
      if (free) {
        this.#waiting.splice(this.#waiting.indexOf(task), 1)
        this.#give(free, task)
      } else if (this.#helpers.size >= this.#most) return
      else if (living.size >= MOST_HELPERS) {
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
      if (task && helper.ended === undefined) this.#settle(task, () => task.reject(new HelperDied(`ended while ${helper.phase ?? 'at work'}`)))
      if (!ready && helper.ended === undefined) this.#startFailed()
      for (const pool of pools) pool.pump()
    }
    child.on('exit', gone)
    child.on('error', gone)
    if (this.#low && child.pid) {
      try {
        setPriority(child.pid, constants.priority.PRIORITY_LOW)
      } catch {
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
    if (place < 0) {
      for (const helper of this.#helpers) if (helper.task === task) this.#end(helper, task.signal?.reason)
      return
    }
    this.#waiting.splice(place, 1)
    this.#settle(task, () => task.reject(task.signal?.reason))
  }

  #settle(task: Waiting, how: () => void): void {
    task.leave()
    how()
  }

  /** One that hangs on a dead disk may outlive its end for long: who waits is told at once, and it still counts. */
  #end(helper: Helper, why: unknown): void {
    if (helper.ended !== undefined) return
    const { task } = helper
    helper.ended = why ?? new HelperDied('ended')
    clearTimeout(helper.timer)
    helper.child.kill('SIGKILL')
    if (task) this.#settle(task, () => task.reject(helper.ended))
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
