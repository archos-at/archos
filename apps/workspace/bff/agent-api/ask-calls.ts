import 'server-only'

import {
  type CallToolResult,
  CLIENT_CAPABILITIES_META_KEY,
  type McpServer,
  MissingRequiredClientCapabilityError,
  ProtocolError,
  ProtocolErrorCode,
  type ServerContext,
} from '@modelcontextprotocol/server'
import { z } from 'zod'
import { ASK_WAIT_SECONDS, type AskState, type AskView, isTerminalAskState } from '@/lib/agent-asks/ask-wire'
import { findOperation } from './catalog'
import { placeFields } from './flat-input'
import { executeOperation, fromOperationResult, runOperation } from './discovery'
import { type OperationInput, type OperationResult, OperationInputError, validateOperationInput } from './dispatch'
import type { AgentOperation } from './operation'
import { callDecision, findVisibleRouteOperation } from './policy'
import type { AgentPrincipal } from './principal'
import { forReader } from './reader'
import type { CallVia, McpCallContext } from './telemetry'
import type { DoorTask, TaskFields } from './door-task'
import { runOfTask } from './run-task-start'
import { cancelRunTask, nextOfRunTask, offersRunTasks } from './run-tasks'
import { offersScriptRun } from './script-run-offer'
import { cancelScriptTask, isScriptTask, nextOfScriptTask } from './script-tasks'
import { PRODUCT_NAME } from '@/lib/brand'
import { PROGRESS_STEP_SECONDS, sendProgress } from './progress'

export const TASKS_EXTENSION = 'io.modelcontextprotocol/tasks'

export const ASK_CREATE = 'agent-ask-create'
const ASK = 'agent-ask'

export function askCreateInputOf(name: unknown, input: unknown): OperationInput | null {
  if (input !== undefined && !isRecord(input)) return null
  if (name !== ASK) return null
  const { act, ...rest } = (input ?? {}) as Record<string, unknown>
  if (act !== undefined && act !== 'ask') return null
  const create = findOperation(ASK_CREATE)
  const placed = create ? placeFields(create, rest) : { input: rest as OperationInput }
  return 'input' in placed ? placed.input : null
}
const ASK_GET = 'agent-ask-get'
const ASK_CANCEL = 'agent-ask-cancel'

const DEFAULT_POLL_MS = 10_000

function askOperations(principal: AgentPrincipal): AskOperations | null {
  const create = findVisibleRouteOperation(principal, ASK_CREATE)
  const get = findVisibleRouteOperation(principal, ASK_GET)
  const cancel = findVisibleRouteOperation(principal, ASK_CANCEL)
  if (!create || !get || !cancel) return null
  if ([create, get, cancel].some((op) => callDecision(principal, op) !== 'run')) return null
  return { create, get, cancel }
}

const offersAskTasks = (principal: AgentPrincipal): boolean => askOperations(principal) !== null

export function declaresTasks(call: Pick<ServerContext, 'mcpReq'>): boolean {
  const envelope: Record<string, unknown> = { ...call.mcpReq.envelope }
  const capabilities = envelope[CLIENT_CAPABILITIES_META_KEY]
  const extensions = isRecord(capabilities) ? capabilities.extensions : undefined
  return isRecord(extensions) && isRecord(extensions[TASKS_EXTENSION])
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isAskView(body: unknown): body is AskView {
  return isRecord(body) && typeof body.id === 'string' && typeof body.state === 'string'
}

type AskRead = { view: AskView; result: OperationResult } | { refusal: CallToolResult; status: number | null }

async function callAsk(ctx: McpCallContext, op: AgentOperation, input: OperationInput): Promise<AskRead> {
  const outcome = await executeOperation(ctx, op, input)
  if ('refusal' in outcome) return { refusal: outcome.refusal, status: null }
  const { result } = outcome
  if (result.ok && isAskView(result.body)) return { view: result.body, result }
  return { refusal: fromOperationResult(op, result), status: result.status }
}

function waitBudget(input: OperationInput): number {
  const body = isRecord(input.body) ? input.body : {}
  return typeof body.waitSeconds === 'number' ? body.waitSeconds : ASK_WAIT_SECONDS
}

const STATUS_TEXT: Readonly<Record<AskState, string>> = {
  submitted: 'The question is recorded; ' + PRODUCT_NAME + ' has not started on it yet.',
  working: PRODUCT_NAME + ' is working on the answer.',
  completed: PRODUCT_NAME + ' answered.',
  canceled: 'The ask was canceled.',
  failed: 'The ask failed.',
  rejected: 'The ask was rejected.',
}

export async function runAskCreate(
  callCtx: McpCallContext,
  input: OperationInput,
  call: ServerContext | null,
): Promise<CallToolResult> {
  const ops = askOperations(callCtx.principal)
  const token = call?.mcpReq._meta?.progressToken
  const tasks = call !== null && declaresTasks(call)
  const budget = waitBudget(input)
  const waits = !ops || !call || (!tasks && (token === undefined || budget === 0))
  const ctx: McpCallContext = { ...callCtx, askPath: waits ? 'wait' : tasks ? 'task' : 'progress' }
  if (waits) return runOperation(ctx, ASK, { ...input, act: 'ask' } as OperationInput)
  try {
    validateOperationInput(ops.create, input)
  } catch (error) {
    if (error instanceof OperationInputError) return runOperation(ctx, ASK, { ...input, act: 'ask' } as OperationInput)
    throw error
  }
  const startedAt = Date.now()
  const body = isRecord(input.body) ? input.body : {}
  const first = await callAsk(ctx, ops.create, { ...input, body: { ...body, waitSeconds: 0 } })
  if ('refusal' in first) return first.refusal
  if (isTerminalAskState(first.view.state)) return fromOperationResult(ops.create, first.result)
  if (tasks) return createTaskResult(first.view)
  return waitWithProgress(ctx, ops, first, { call, token: token as string | number, budget, startedAt })
}

async function waitWithProgress(
  ctx: McpCallContext,
  ops: Record<'create' | 'get', AgentOperation>,
  first: { view: AskView; result: OperationResult },
  wait: { call: ServerContext; token: string | number; budget: number; startedAt: number },
): Promise<CallToolResult> {
  let current = first
  let reported = -1
  while (!isTerminalAskState(current.view.state) && !wait.call.mcpReq.signal.aborted) {
    const elapsed = Math.round(Date.now() - wait.startedAt) / 1_000
    const remaining = Math.floor(wait.budget - elapsed)
    if (remaining < 1) break
    if (elapsed > reported) {
      reported = elapsed
      await sendProgress(wait.call, wait.token, { progress: elapsed, total: wait.budget, message: STATUS_TEXT[current.view.state] })
    }
    const next = await callAsk(ctx, ops.get, {
      params: { id: current.view.id },
      query: { waitSeconds: Math.min(PROGRESS_STEP_SECONDS, remaining) },
    })
    if ('refusal' in next) break
    current = next
  }
  return fromOperationResult(ops.create, current.result)
}

function taskOf(view: AskView): TaskFields {
  const terminal = isTerminalAskState(view.state)
  return {
    taskId: view.id,
    status: view.state === 'canceled' ? 'cancelled' : terminal ? 'completed' : 'working',
    statusMessage: view.reason ?? STATUS_TEXT[view.state],
    createdAt: view.createdAt,
    lastUpdatedAt: view.updatedAt,
    ttlMs: null,
    ...(terminal ? {} : { pollIntervalMs: (view.pollAfterSeconds ?? 0) * 1_000 || DEFAULT_POLL_MS }),
  }
}

function createTaskResult(view: AskView): CallToolResult {
  return { resultType: 'task', ...taskOf(view) } as unknown as CallToolResult
}

const taskParams = z.object({ taskId: z.string().min(1) }).passthrough()

const unknownTask = () => new ProtocolError(ProtocolErrorCode.InvalidParams, 'Unknown task: no ask, task run or script run of yours has this id.')

function requireDeclared(call: ServerContext): void {
  if (!declaresTasks(call)) {
    throw new MissingRequiredClientCapabilityError({ requiredCapabilities: { extensions: { [TASKS_EXTENSION]: {} } } })
  }
}

async function readTask(
  ctx: McpCallContext,
  op: AgentOperation,
  taskId: string,
  waitSeconds = 0,
): Promise<{ view: AskView; result: OperationResult }> {
  if (!z.guid().safeParse(taskId).success) throw unknownTask()
  const read = await callAsk(ctx, op, { params: { id: taskId }, query: { waitSeconds } })
  if ('view' in read) return read
  throw unreadable(read)
}

const unreadable = ({ status, refusal }: { status: number | null; refusal: CallToolResult }): ProtocolError =>
  status === 404 ? unknownTask() : new ProtocolError(ProtocolErrorCode.InternalError, textOf(refusal))

const textOf = (result: CallToolResult): string =>
  result.content.map((block) => (block.type === 'text' ? block.text : '')).join(' ').trim() || 'The task could not be read.'

function doorTaskOf(ctx: McpCallContext, ops: Pick<AskOperations, 'create'>, { view, result }: { view: AskView; result: OperationResult }): DoorTask {
  const task = taskOf(view)
  const ended = isTerminalAskState(view.state)
  return { ended, task: task.status === 'completed' ? { ...task, result: forReader(ctx, fromOperationResult(ops.create, result)) } : task }
}

type AskOperations = Record<'create' | 'get' | 'cancel', AgentOperation>

const via = (ctx: McpCallContext, how: CallVia): McpCallContext => ({ ...ctx, via: how })

export const offersTasks = (principal: AgentPrincipal): boolean =>
  offersAskTasks(principal) || offersScriptRun(principal) || offersRunTasks(principal)

export async function readDoorTask(ctx: McpCallContext, taskId: string, waitSeconds = 0, seen?: string): Promise<DoorTask> {
  if (isScriptTask(taskId)) {
    const found = await nextOfScriptTask(ctx.principal, taskId, waitSeconds, seen)
    if (!found) throw unknownTask()
    return found
  }
  const run = runOfTask(taskId)
  if (run) {
    const read = await nextOfRunTask(ctx, run, waitSeconds, seen)
    if ('task' in read) return read.task
    throw unreadable(read)
  }
  const ops = askOperations(ctx.principal)
  if (!ops) throw unknownTask()
  return doorTaskOf(ctx, ops, await readTask(ctx, ops.get, taskId, waitSeconds))
}

async function cancelDoorTask(ctx: McpCallContext, taskId: string): Promise<void> {
  if (isScriptTask(taskId)) {
    if (!(await cancelScriptTask(ctx.principal, taskId))) throw unknownTask()
    return
  }
  const run = runOfTask(taskId)
  if (run) {
    const refused = await cancelRunTask(ctx, run)
    if (refused) throw unreadable(refused)
    return
  }
  const ops = askOperations(ctx.principal)
  if (!ops || !z.guid().safeParse(taskId).success) throw unknownTask()
  const read = await callAsk(ctx, ops.cancel, { params: { id: taskId } })
  if ('view' in read || read.status === 409) return
  throw unreadable(read)
}

export function registerTasks(server: McpServer, ctx: McpCallContext): void {
  server.server.setRequestHandler('tasks/get', { params: taskParams }, async ({ taskId }, call) => {
    requireDeclared(call)
    return { ...(await readDoorTask(via(ctx, 'tasks/get'), taskId)).task }
  })
  server.server.setRequestHandler('tasks/cancel', { params: taskParams }, async ({ taskId }, call) => {
    requireDeclared(call)
    await cancelDoorTask(via(ctx, 'tasks/cancel'), taskId)
    return {}
  })
  server.server.setRequestHandler('tasks/update', { params: taskParams }, async ({ taskId }, call) => {
    requireDeclared(call)
    await readDoorTask(via(ctx, 'tasks/update'), taskId)
    return {}
  })
}
