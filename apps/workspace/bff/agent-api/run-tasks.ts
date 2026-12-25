import 'server-only'

import type { CallToolResult } from '@modelcontextprotocol/server'
import { PRODUCT_NAME } from '@/lib/brand'
import { type RunPhase, type RunView, runViewSchema } from '@/lib/runs/run-ledger-types'
import { isActiveTaskRunStatus } from '@/lib/tasks/task-vocabulary'
import { executeOperation, fromOperationResult } from './discovery'
import type { DoorTask } from './door-task'
import type { AgentOperation } from './operation'
import { callDecision, findVisibleRouteOperation } from './policy'
import type { AgentPrincipal } from './principal'
import { forReader } from './reader'
import { RUN_POLL_MS, type RunPlace, runTaskId } from './run-task-start'
import type { McpCallContext } from './telemetry'

const PHASE_TEXT: Readonly<Record<RunPhase, string>> = {
  planning: 'planning the work',
  researching: 'researching',
  checking: 'checking what it found',
  writing: 'writing the report',
  filed: 'filing the report',
}

export type RunTaskRead = { task: DoorTask } | { status: number; refusal: CallToolResult }

function runOperations(principal: AgentPrincipal): { get: AgentOperation; cancel: AgentOperation } | null {
  const get = findVisibleRouteOperation(principal, 'task-run-get')
  const cancel = findVisibleRouteOperation(principal, 'task-run-cancel')
  if (!get || !cancel) return null
  return [get, cancel].every((op) => callDecision(principal, op) === 'run') ? { get, cancel } : null
}

export const offersRunTasks = (principal: AgentPrincipal): boolean => runOperations(principal) !== null

const NOT_OFFERED = { status: 404, refusal: { content: [] } } as const satisfies RunTaskRead

function messageOf({ status, ledger }: RunView): string {
  if (ledger?.status === 'cancelled') return 'The run was cancelled.'
  if (!isActiveTaskRunStatus(status)) return status === 'succeeded' ? 'The run ended.' : `The run ended without finishing: ${status}.`
  if (ledger?.status === 'waiting') return `The run waits for a person to answer it in its conversation in ${PRODUCT_NAME}.`
  const phase = ledger?.phases.at(-1)?.phase
  return phase ? `${PRODUCT_NAME} is ${PHASE_TEXT[phase]}.` : status === 'queued' ? 'The run is queued.' : `${PRODUCT_NAME} is starting the run.`
}

function runTask(place: RunPlace, view: RunView, answer: () => CallToolResult): DoorTask {
  const cancelled = view.ledger?.status === 'cancelled'
  const ended = cancelled || !isActiveTaskRunStatus(view.status)
  const failed = view.status !== 'succeeded' && !(view.status === 'interrupted' && view.report?.text)
  const readAt = new Date().toISOString()
  const updated = [view.updatedAt, view.ledger?.updatedAt].filter((at): at is string => at !== undefined).sort()
  return {
    ended,
    task: {
      taskId: runTaskId(place),
      status: cancelled ? 'cancelled' : ended ? 'completed' : 'working',
      statusMessage: messageOf(view),
      createdAt: view.createdAt ?? readAt,
      lastUpdatedAt: updated.at(-1) ?? readAt,
      ttlMs: null,
      ...(ended ? {} : { pollIntervalMs: RUN_POLL_MS }),
      ...(ended && !cancelled ? { result: { ...answer(), ...(failed ? { isError: true } : {}) } } : {}),
    },
  }
}

async function readOnce(ctx: McpCallContext, get: AgentOperation, place: RunPlace): Promise<RunTaskRead> {
  const outcome = await executeOperation(ctx, get, {
    params: { id: place.projectId, runId: place.runId },
    query: { include: 'times' },
  })
  if ('refusal' in outcome) return outcome
  const { result } = outcome
  if (!result.ok) return { status: result.status, refusal: fromOperationResult(get, result) }
  return { task: runTask(place, runViewSchema.parse(result.body), () => forReader(ctx, fromOperationResult(get, result))) }
}

export async function nextOfRunTask(
  ctx: McpCallContext,
  place: RunPlace,
  waitSeconds: number,
  seen: string | undefined,
): Promise<RunTaskRead> {
  const ops = runOperations(ctx.principal)
  if (!ops) return NOT_OFFERED
  const until = Date.now() + waitSeconds * 1_000
  for (;;) {
    const read = await readOnce(ctx, ops.get, place)
    if (!('task' in read) || read.task.ended || read.task.task.lastUpdatedAt !== seen || Date.now() >= until) return read
    await new Promise((resolve) => setTimeout(resolve, RUN_POLL_MS))
  }
}

export async function cancelRunTask(ctx: McpCallContext, place: RunPlace): Promise<{ status: number; refusal: CallToolResult } | null> {
  const ops = runOperations(ctx.principal)
  if (!ops) return NOT_OFFERED
  const outcome = await executeOperation(ctx, ops.cancel, { params: { id: place.projectId, runId: place.runId } })
  if ('refusal' in outcome) return outcome
  const { result } = outcome
  return result.ok || result.status === 409 ? null : { status: result.status, refusal: fromOperationResult(ops.cancel, result) }
}
