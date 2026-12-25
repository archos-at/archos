import 'server-only'

import { randomUUID } from 'node:crypto'
import type { CallToolResult, ServerContext } from '@modelcontextprotocol/server'
import { changeCachedOrRefuse, getCachedOrRefuse, setCachedOrRefuse } from '@/lib/cache'
import type { DoorTask, TaskFields } from './door-task'
import { problemFailure } from './door-problem'
import type { AgentPrincipal } from './principal'

export const SCRIPT_ANSWERS_DIRECTLY_MS = 5_000
export const SCRIPT_TASK_KEPT_MS = 60 * 60 * 1000
const BEAT_MS = 2_000
const LOST_AFTER_MS = 30_000
const READ_EVERY_MS = 1_000
const KEEP_ATTEMPTS = 3
const TASK_ID = /^script-[0-9a-f-]{36}$/

interface StoredRun {
  owner: string
  status: TaskFields['status']
  message: string
  createdAt: string
  changedAt: string
  aliveAt: number
  result?: CallToolResult
}

const BROKEN_OFF =
  'The server that ran this script stopped before it ended. Calls the script had made may have changed something, so check before running it again.'

const runKey = (taskId: string) => `script-task:${taskId}`
const cancelKey = (taskId: string) => `script-task-cancel:${taskId}`

const ownerOf = ({ session, clientId }: AgentPrincipal) => `${session.organizationId}:${session.userId}:${clientId ?? ''}`

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

const read = <T>(key: string) => getCachedOrRefuse<T | null>(key, SCRIPT_TASK_KEPT_MS, async () => null, () => false)

const textOf = (result: CallToolResult): string => {
  const [first] = result.content
  return first?.type === 'text' ? first.text : 'The script ended.'
}

export const isScriptTask = (taskId: string): boolean => TASK_ID.test(taskId)

function taskOf(taskId: string, run: StoredRun): DoorTask {
  const working = run.status === 'working'
  return {
    ended: !working,
    task: {
      taskId,
      status: run.status,
      statusMessage: run.message,
      createdAt: run.createdAt,
      lastUpdatedAt: run.changedAt,
      ttlMs: SCRIPT_TASK_KEPT_MS,
      ...(working ? { pollIntervalMs: BEAT_MS } : {}),
      ...(run.status === 'completed' && run.result ? { result: run.result } : {}),
    },
  }
}

function endedRun(run: StoredRun, result: CallToolResult, stopped: boolean): StoredRun {
  const ended = { ...run, changedAt: new Date().toISOString() }
  if (stopped && result.isError) return { ...ended, status: 'cancelled', message: textOf(result) }
  return { ...ended, status: 'completed', message: 'The script ended.', result }
}

async function keepEnd(taskId: string, run: StoredRun): Promise<void> {
  for (let attempt = 1; attempt <= KEEP_ATTEMPTS; attempt += 1) {
    try {
      await toldUnlessEnded(taskId, run)
      return
    } catch (error) {
      console.error('[mcp] the end of a script task was not kept', attempt, error)
      await pause(READ_EVERY_MS)
    }
  }
}

const hasEnded = (run: StoredRun | null): boolean => run !== null && run.status !== 'working'

const toldUnlessEnded = (taskId: string, next: StoredRun): Promise<StoredRun | null> =>
  changeCachedOrRefuse<StoredRun>(runKey(taskId), SCRIPT_TASK_KEPT_MS, (held) => (hasEnded(held) ? null : next))

async function beat(taskId: string, run: StoredRun, message: string, stop: AbortController): Promise<StoredRun> {
  const now = Date.now()
  const next = { ...run, aliveAt: now, ...(message === run.message ? {} : { message, changedAt: new Date(now).toISOString() }) }
  try {
    if (await read<boolean>(cancelKey(taskId))) stop.abort()
    if (hasEnded(await toldUnlessEnded(taskId, next))) stop.abort()
  } catch (error) {
    console.warn('[mcp] a script task missed a beat', error)
  }
  return next
}

async function followToTheEnd(
  taskId: string,
  started: StoredRun,
  running: Promise<CallToolResult>,
  message: () => string,
  stop: AbortController,
): Promise<void> {
  let run = started
  let result: CallToolResult | undefined
  const ending = running.then((ended) => {
    result = ended
  })
  while (result === undefined) {
    await Promise.race([ending, pause(BEAT_MS)])
    if (result === undefined) run = await beat(taskId, run, message(), stop)
  }
  await keepEnd(taskId, endedRun(run, result, stop.signal.aborted))
}

export async function runAsTask(
  principal: AgentPrincipal,
  call: Pick<ServerContext, 'mcpReq'>,
  work: (signal: AbortSignal) => Promise<CallToolResult>,
  message: () => string,
): Promise<CallToolResult> {
  const stop = new AbortController()
  const callerGone = () => stop.abort()
  const { signal } = call.mcpReq
  if (signal.aborted) stop.abort()
  signal.addEventListener('abort', callerGone, { once: true })
  const running = work(stop.signal).catch((error: unknown) => {
    console.error('[mcp] a script task failed', error)
    return problemFailure('The script broke off.', 500, 'INTERNAL_ERROR')
  })
  const direct = await Promise.race([running, pause(SCRIPT_ANSWERS_DIRECTLY_MS)])
  if (direct) return direct
  const taskId = `script-${randomUUID()}`
  const now = new Date()
  const started: StoredRun = {
    owner: ownerOf(principal),
    status: 'working',
    message: message(),
    createdAt: now.toISOString(),
    changedAt: now.toISOString(),
    aliveAt: now.getTime(),
  }
  try {
    await setCachedOrRefuse(runKey(taskId), started, SCRIPT_TASK_KEPT_MS)
  } catch (error) {
    console.warn('[mcp] a script stays a plain call: its task could not be stored', error)
    return running
  }
  signal.removeEventListener('abort', callerGone)
  void followToTheEnd(taskId, started, running, message, stop)
  return { resultType: 'task', ...taskOf(taskId, started).task } as unknown as CallToolResult
}

const isLost = (run: StoredRun): boolean => run.status === 'working' && Date.now() - run.aliveAt >= LOST_AFTER_MS

const brokenOff = (run: StoredRun): StoredRun => ({ ...run, status: 'completed', message: BROKEN_OFF, result: problemFailure(BROKEN_OFF, 503, 'UNAVAILABLE') })

export async function readScriptTask(principal: AgentPrincipal, taskId: string): Promise<DoorTask | null> {
  const run = await read<StoredRun>(runKey(taskId))
  if (!run || run.owner !== ownerOf(principal)) return null
  if (!isLost(run)) return taskOf(taskId, run)
  const told = await changeCachedOrRefuse<StoredRun>(runKey(taskId), SCRIPT_TASK_KEPT_MS, (held) => (held && isLost(held) ? brokenOff(held) : null))
  return told && taskOf(taskId, told)
}

export async function nextOfScriptTask(
  principal: AgentPrincipal,
  taskId: string,
  waitSeconds: number,
  seen: string | undefined,
): Promise<DoorTask | null> {
  const until = Date.now() + waitSeconds * 1_000
  for (;;) {
    const found = await readScriptTask(principal, taskId)
    if (!found || found.ended || found.task.lastUpdatedAt !== seen || Date.now() >= until) return found
    await pause(READ_EVERY_MS)
  }
}

export async function cancelScriptTask(principal: AgentPrincipal, taskId: string): Promise<boolean> {
  const found = await readScriptTask(principal, taskId)
  if (!found) return false
  if (!found.ended) await setCachedOrRefuse(cancelKey(taskId), true, SCRIPT_TASK_KEPT_MS)
  return true
}
