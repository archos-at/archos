import 'server-only'

import { setTimeout as sleep } from 'node:timers/promises'
import {
  CLIENT_CAPABILITIES_META_KEY,
  ProtocolError,
  ProtocolErrorCode,
  SUBSCRIPTION_ID_META_KEY,
  TRACEPARENT_META_KEY,
} from '@modelcontextprotocol/server'
import { z } from 'zod'
import { MEMBERSHIP_RETRY_MS, membershipNow } from '@/lib/auth/pinned-session'
import { TASKS_EXTENSION, readDoorTask } from '../ask-calls'
import type { DoorTask } from '../door-task'
import { type BesideStream, besideStreamOf, messageOf } from './listen-beside'
import type { AgentPrincipal } from '../principal'
import type { McpCallContext } from '../telemetry'

export const MAX_LISTENED_TASKS = 20

export const TASK_LISTEN_KEEP_ALIVE_MS = 15_000

export const TASK_FOLLOW_WAIT_SECONDS = 15

const listenSchema = z.object({
  id: z.union([z.string(), z.number()]),
  params: z.object({
    notifications: z.object({ taskIds: z.array(z.string()).max(MAX_LISTENED_TASKS) }).passthrough(),
    _meta: z.record(z.string(), z.unknown()).optional(),
  }),
})

type ListenMessage = z.infer<typeof listenSchema>

export function asksForTasks(body: unknown): boolean {
  const message = body as { method?: unknown; params?: { notifications?: { taskIds?: unknown } } } | null
  return message?.method === 'subscriptions/listen' && Array.isArray(message.params?.notifications?.taskIds)
}

export function jsonRpcError(id: string | number | null, code: number, message: string, data?: unknown, status = 200): Response {
  return Response.json({ jsonrpc: '2.0', id, error: { code, message, ...(data === undefined ? {} : { data }) } }, { status })
}

function declaresTasks(meta: Record<string, unknown> | undefined): boolean {
  const capabilities = meta?.[CLIENT_CAPABILITIES_META_KEY] as { extensions?: Record<string, unknown> } | undefined
  return typeof capabilities?.extensions === 'object' && capabilities.extensions !== null && TASKS_EXTENSION in capabilities.extensions
}

async function readable(ctx: McpCallContext, taskId: string, waitSeconds: number, seen?: string): Promise<DoorTask | null> {
  try {
    return await readDoorTask(ctx, taskId, waitSeconds, seen)
  } catch (error) {
    if (error instanceof ProtocolError && error.code === ProtocolErrorCode.InvalidParams) return null
    throw error
  }
}

interface AskedTasks {
  readonly subscriptionId: string | number
  readonly ctx: McpCallContext
  readonly first: ReadonlyMap<string, DoorTask>
}

const requestIdOf = (body: unknown): string | number | null => (body as { id?: string | number } | null)?.id ?? null

export async function serveTaskListen(
  body: unknown,
  door: { principal: AgentPrincipal },
  signal: AbortSignal,
  onerror: (error: Error) => void,
  opened: Response,
): Promise<Response> {
  const beside = await besideStreamOf(opened)
  if (!beside) {
    return opened.body?.locked ? jsonRpcError(requestIdOf(body), ProtocolErrorCode.InternalError, 'The subscriptions could not be opened; listen again.') : opened
  }
  const asked = await askedTasksOf(body, door, onerror)
  if (asked instanceof Response) {
    beside.cancel()
    return asked
  }
  return streamTasks(asked, signal, onerror, beside)
}

async function askedTasksOf(body: unknown, door: { principal: AgentPrincipal }, onerror: (error: Error) => void): Promise<AskedTasks | Response> {
  const parsed = listenSchema.safeParse(body)
  const id = requestIdOf(body)
  if (!parsed.success) return jsonRpcError(id, ProtocolErrorCode.InvalidParams, `Invalid params: taskIds takes at most ${MAX_LISTENED_TASKS} task ids.`)
  const message: ListenMessage = parsed.data
  const meta = message.params._meta
  if (!declaresTasks(meta)) {
    return jsonRpcError(message.id, ProtocolErrorCode.MissingRequiredClientCapability, `Listening to tasks needs the ${TASKS_EXTENSION} extension.`, {
      requiredCapabilities: { extensions: { [TASKS_EXTENSION]: {} } },
    }, 400)
  }
  const traceparent = meta?.[TRACEPARENT_META_KEY]
  const ctx: McpCallContext = {
    principal: door.principal,
    via: 'subscriptions/listen',
    protocol: { era: 'modern', tasks: true, ...(typeof traceparent === 'string' ? { traceparent } : {}) },
  }

  const asked = [...new Set(message.params.notifications.taskIds)]
  const first = new Map<string, DoorTask>()
  try {
    for (const taskId of asked) {
      const read = await readable(ctx, taskId, 0)
      if (read) first.set(taskId, read)
    }
  } catch (error) {
    onerror(error instanceof Error ? error : new Error(String(error)))
    return jsonRpcError(message.id, ProtocolErrorCode.InternalError, 'The tasks could not be read; listen again.')
  }
  return { subscriptionId: message.id, ctx, first }
}

function streamTasks({ subscriptionId, ctx, first }: AskedTasks, signal: AbortSignal, onerror: (error: Error) => void, beside: BesideStream): Response {
  const grantsResources = Object.keys(beside.granted).length > 0
  const encoder = new TextEncoder()
  const stamp = { [SUBSCRIPTION_ID_META_KEY]: subscriptionId }
  let controller!: ReadableStreamDefaultController<Uint8Array>
  let closed = false
  let keepAlive: ReturnType<typeof setInterval> | undefined
  const write = (frame: string) => {
    if (closed) return
    try {
      controller.enqueue(encoder.encode(frame))
    } catch (error) {
      onerror(error instanceof Error ? error : new Error(String(error)))
    }
  }
  const send = (payload: object) => write(`event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', ...payload })}\n\n`)
  const notify = (task: object) => send({ method: 'notifications/tasks', params: { ...task, _meta: stamp } })
  const close = (closingFrame: string | null) => {
    if (closed) return
    if (closingFrame !== null) write(closingFrame)
    closed = true
    if (keepAlive !== undefined) clearInterval(keepAlive)
    signal.removeEventListener('abort', onAbort)
    beside.cancel()
    try {
      controller.close()
    } catch {
      // already closed by the reader
    }
  }
  const onAbort = () => close(null)

  async function follow(taskId: string, start: DoorTask): Promise<boolean> {
    let last = start
    while (!closed && !last.ended) {
      const next = await readable(ctx, taskId, TASK_FOLLOW_WAIT_SECONDS, last.task.lastUpdatedAt)
      if (!next || closed) return false
      const membership = await membershipNow(ctx.principal.session)
      if (membership === 'left') return false
      if (membership === 'unknown') {
        await sleep(MEMBERSHIP_RETRY_MS)
        continue
      }
      if (next.ended !== last.ended || next.task.statusMessage !== last.task.statusMessage || next.task.lastUpdatedAt !== last.task.lastUpdatedAt) notify(next.task)
      last = next
    }
    return last.ended
  }

  async function followed(taskId: string, start: DoorTask): Promise<boolean> {
    const ended = await follow(taskId, start)
    if (!ended && grantsResources) close(null)
    return ended
  }

  async function forwardUntilClosing({ frames }: BesideStream): Promise<string | null> {
    let closingFrame: string | null = null
    for await (const frame of frames) {
      if (messageOf(frame)?.result === undefined) write(frame)
      else closingFrame = frame
    }
    return closingFrame
  }

  const body = new ReadableStream<Uint8Array>({
    start(streamController) {
      controller = streamController
      send({ method: 'notifications/subscriptions/acknowledged', params: { notifications: { ...beside.granted, taskIds: [...first.keys()] }, _meta: stamp } })
      for (const read of first.values()) notify(read.task)
      keepAlive = setInterval(() => write(': keepalive\n\n'), TASK_LISTEN_KEEP_ALIVE_MS)
      const allFollowed = Promise.all([...first].map(([taskId, read]) => followed(taskId, read)))
      void Promise.all([forwardUntilClosing(beside), allFollowed]).then(
        ([closingFrame, ended]) => close(ended.every(Boolean) ? closingFrame : null),
        (error: unknown) => {
          onerror(error instanceof Error ? error : new Error(String(error)))
          close(null)
        },
      )
    },
    cancel() {
      close(null)
    },
  })
  if (signal.aborted) close(null)
  else signal.addEventListener('abort', onAbort, { once: true })
  return new Response(body, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  })
}
