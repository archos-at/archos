import 'server-only'

import type { CallToolResult } from '@modelcontextprotocol/server'
import WebSocket from 'ws'
import { z } from 'zod'
import { isAgentKind } from '@/lib/agent-kind'
import type { JsonSchemaNode } from '@/lib/api/zod-json-schema'
import { needsThePerson } from './confirmation'
import { callOperationTool } from './discovery-call'
import { isRecord } from './discovery-results'
import { problemFailure } from './door-problem'
import { doorOfPrincipal, findVisibleBackendOperation, findVisibleOperation } from './policy'
import type { AgentPrincipal } from './principal'
import { type McpCallContext, recordOperationCalled } from './telemetry'

export const SCRIPT_RUN = 'script-run'

export const SCRIPT_LIMITS = Object.freeze({
  maxSourceChars: 200_000,
  maxOperations: 32,
  defaultSeconds: 60,
  maxSeconds: 180,
  maxInlineFileBytes: 4 * 1024 * 1024,
  maxToolResultBytes: 16 * 1024 * 1024,
})

const OPEN_TIMEOUT_MS = 10_000
const BUSY_RETRIES = 3
const BUSY_BACKOFF_MS = 500

export function codeRunnerUrl(): string | null {
  const url = process.env.CODE_RUNNER_URL?.trim()
  return url ? url : null
}

export function offersScriptRun(principal: Pick<AgentPrincipal, 'actor' | 'door'>): boolean {
  return !isAgentKind(principal.actor) && doorOfPrincipal(principal) === 'office' && codeRunnerUrl() !== null
}

export function scriptToolName(operation: string): string {
  return operation.replaceAll('-', '_')
}

export const SCRIPT_RUN_TOOL: { title: string; description: string; inputSchema: JsonSchemaNode } = {
  title: 'Run a script',
  description:
    'Runs one JavaScript or TypeScript module in a sandbox with no network, as the signed-in person: for a chain where one ' +
    "result feeds the next call, the same call over many items, or filtering and computing over large results; " +
    'independent look-ups stay separate calls. The default export receives `input`; what it returns comes back as ' +
    '`value`. It calls only the operations named in `operations`: `import { tools } from "agent-tools"`, then ' +
    '`await tools.project_list({ query: {} })` (the name with _ for -; the argument is what call-operation takes as `input`, ' +
    'for an agent read tool its own arguments). A refused call throws its reason. Destructive operations and decisions ' +
    'only the person makes are refused inside a script: call them on their own. Files it writes under /workspace come ' +
    'back base64 (4 MiB in all); docx, exceljs, pdf-lib, papaparse, mathjs, date-fns, jszip, vega-lite and pptxgenjs ' +
    'can be imported. At most 50 calls and 180 s.',
  inputSchema: {
    type: 'object',
    properties: {
      source: {
        type: 'string',
        minLength: 1,
        maxLength: SCRIPT_LIMITS.maxSourceChars,
        description: 'The module: `export default async (input) => { … }`.',
      },
      language: { type: 'string', enum: ['ts', 'js'], description: 'Default ts.' },
      input: { description: 'Any JSON, handed to the default export.' },
      operations: {
        type: 'array',
        maxItems: SCRIPT_LIMITS.maxOperations,
        uniqueItems: true,
        items: { type: 'string', minLength: 1, maxLength: 100 },
        description: 'The operation names the script may call, as search-operations gives them.',
      },
      timeoutSeconds: {
        type: 'integer',
        minimum: 1,
        maximum: SCRIPT_LIMITS.maxSeconds,
        description: `Default ${SCRIPT_LIMITS.defaultSeconds}.`,
      },
    },
    required: ['source'],
    additionalProperties: false,
  },
}

const scriptInput = z.object({
  source: z.string().min(1).max(SCRIPT_LIMITS.maxSourceChars),
  language: z.enum(['ts', 'js']).optional(),
  input: z.unknown().optional(),
  operations: z.array(z.string().min(1).max(100)).max(SCRIPT_LIMITS.maxOperations).optional(),
  timeoutSeconds: z.number().int().min(1).max(SCRIPT_LIMITS.maxSeconds).optional(),
})

type ScriptInput = z.infer<typeof scriptInput>

export interface ScriptCall {
  operation: string
  ok: boolean
}

interface RunnerFile {
  path: string
  base64: string
  size: number
}

interface RunnerBody {
  status: string
  value: unknown
  stdout: string
  stderr: string
  files: RunnerFile[]
  durationMs: number
}

type ToolReply = { ok: true; value: unknown } | { ok: false; error: string }

type CallAnswer = (operation: string, args: unknown) => Promise<ToolReply>

class RunnerUnavailable extends Error {}

function socketUrl(base: string): string {
  const trimmed = base.replace(/\/+$/, '')
  return `${trimmed.replace(/^http/, 'ws')}/run`
}

function valueOf(result: CallToolResult): unknown {
  if (result.structuredContent !== undefined) return result.structuredContent
  const text = result.content
    ?.filter((part) => part.type === 'text')
    .map((part) => (part as { text: string }).text)
    .join('\n')
  if (text === undefined) return null
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

function refusalText(result: CallToolResult): string {
  const text = result.content
    ?.filter((part) => part.type === 'text')
    .map((part) => (part as { text: string }).text)
    .join('\n')
  return text || 'The operation was refused.'
}

export function scriptCallRefusal(principal: AgentPrincipal, operation: string, input: unknown): string | null {
  const catalog = findVisibleOperation(principal, operation)
  if (!catalog && !findVisibleBackendOperation(principal, operation)) {
    return `${operation} is not an operation this connection may run.`
  }
  if (catalog && needsThePerson(principal, { operation, input: isRecord(input) ? input : {} })) {
    return `${operation} is destructive or the person's decision, so it does not run inside a script. Call it on its own with call-operation.`
  }
  return null
}

function answerer(ctx: McpCallContext, declared: ReadonlyMap<string, string>, calls: ScriptCall[]): CallAnswer {
  return async (tool, args) => {
    const operation = declared.get(tool)
    if (!operation) return { ok: false, error: `${tool} was not named in operations.` }
    const refused = scriptCallRefusal(ctx.principal, operation, args)
    if (refused) {
      calls.push({ operation, ok: false })
      return { ok: false, error: refused }
    }
    const result = await callOperationTool(ctx, { name: operation, input: isRecord(args) ? args : {} })
    calls.push({ operation, ok: !result.isError })
    return result.isError ? { ok: false, error: refusalText(result) } : { ok: true, value: valueOf(result) }
  }
}

function toolResultMessage(id: unknown, reply: ToolReply): string {
  const body = JSON.stringify({ type: 'tool_result', id, ...reply })
  if (Buffer.byteLength(body) <= SCRIPT_LIMITS.maxToolResultBytes) return body
  const error = `The answer was larger than ${SCRIPT_LIMITS.maxToolResultBytes} bytes. Ask for less per call.`
  return JSON.stringify({ type: 'tool_result', id, ok: false, error })
}

function exchange(url: string, payload: Record<string, unknown>, answer: CallAnswer, deadlineMs: number): Promise<{ status: number; body: unknown }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, { handshakeTimeout: OPEN_TIMEOUT_MS, maxPayload: 128 * 1024 * 1024 })
    const timer = setTimeout(() => {
      ws.terminate()
      reject(new RunnerUnavailable('the code runner did not answer in time'))
    }, deadlineMs)
    const settle = (fn: () => void) => {
      clearTimeout(timer)
      fn()
    }
    ws.on('open', () => ws.send(JSON.stringify({ type: 'run', ...payload })))
    ws.on('unexpected-response', (_req, res) => {
      settle(() => resolve({ status: res.statusCode ?? 502, body: {} }))
      ws.terminate()
    })
    ws.on('message', (raw) => {
      let message: unknown
      try {
        message = JSON.parse(String(raw))
      } catch {
        return
      }
      if (!isRecord(message)) return
      if (message.type === 'result') {
        settle(() => resolve({ status: typeof message.status === 'number' ? message.status : 500, body: message.body }))
        ws.close()
        return
      }
      if (message.type === 'tool_call') {
        const id = message.id
        void answer(String(message.name ?? ''), message.args)
          .catch((): ToolReply => ({ ok: false, error: `the call to ${String(message.name)} failed on the server` }))
          .then((reply) => {
            if (ws.readyState === WebSocket.OPEN) ws.send(toolResultMessage(id, reply))
          })
      }
    })
    ws.on('error', (error) => settle(() => reject(new RunnerUnavailable(error.message))))
    ws.on('close', () => settle(() => reject(new RunnerUnavailable('the code runner closed the run without a result'))))
  })
}

async function runUntilFree(url: string, payload: Record<string, unknown>, answer: CallAnswer, deadlineMs: number) {
  let answered = await exchange(url, payload, answer, deadlineMs)
  for (let attempt = 0; attempt < BUSY_RETRIES && answered.status === 503; attempt++) {
    await new Promise((done) => setTimeout(done, BUSY_BACKOFF_MS * (attempt + 1)))
    answered = await exchange(url, payload, answer, deadlineMs)
  }
  return answered
}

function runnerBody(body: unknown): RunnerBody {
  const record = isRecord(body) ? body : {}
  const files = Array.isArray(record.files)
    ? record.files.filter(isRecord).map((file) => ({
        path: String(file.path ?? ''),
        base64: String(file.base64 ?? ''),
        size: typeof file.size === 'number' ? file.size : 0,
      }))
    : []
  return {
    status: String(record.status ?? 'error'),
    value: record.value ?? null,
    stdout: String(record.stdout ?? ''),
    stderr: String(record.stderr ?? ''),
    files,
    durationMs: typeof record.durationMs === 'number' ? record.durationMs : 0,
  }
}

function inlineFiles(files: RunnerFile[]): Array<{ path: string; size: number; base64?: string }> {
  let budget = SCRIPT_LIMITS.maxInlineFileBytes
  return files.map((file) => {
    if (file.size > budget) return { path: file.path, size: file.size }
    budget -= file.size
    return file
  })
}

export function scriptResult(body: RunnerBody, calls: ScriptCall[]): CallToolResult {
  const files = inlineFiles(body.files)
  const structured = { status: body.status, value: body.value, stdout: body.stdout, stderr: body.stderr, files, calls, durationMs: body.durationMs }
  const left = files.filter((file) => file.base64 === undefined).map((file) => file.path)
  const note = left.length > 0 ? `\nOver the 4 MiB returned: ${left.join(', ')}. Write less, or file them from the script.` : ''
  const failed = calls.filter((call) => !call.ok).length
  const head = `Run ${body.status} in ${body.durationMs} ms; ${calls.length} call${calls.length === 1 ? '' : 's'}${failed ? `, ${failed} refused` : ''}.`
  return {
    ...(body.status === 'ok' ? {} : { isError: true }),
    content: [{ type: 'text', text: `${head}${note}\n${JSON.stringify(structured)}` }],
    structuredContent: structured,
  }
}

function declaredOperations(principal: AgentPrincipal, names: readonly string[]): Map<string, string> | string {
  const declared = new Map<string, string>()
  for (const name of names) {
    if (!findVisibleOperation(principal, name) && !findVisibleBackendOperation(principal, name)) {
      return `${name} is not an operation this connection may run. Use search-operations to find the right name.`
    }
    const tool = scriptToolName(name)
    if (declared.has(tool)) return `${name} and ${declared.get(tool)} share the script name ${tool}.`
    declared.set(tool, name)
  }
  return declared
}

export async function runScript(ctx: McpCallContext, args: unknown): Promise<CallToolResult> {
  const startedAt = Date.now()
  const record = (status: number) => recordOperationCalled(ctx, { operation: SCRIPT_RUN, domain: null, decision: 'run', status, startedAt })
  const url = codeRunnerUrl()
  if (!url || !offersScriptRun(ctx.principal)) {
    record(404)
    return problemFailure(`${SCRIPT_RUN} is not offered on this connection.`, 404, 'UNKNOWN_OPERATION')
  }
  const parsed = scriptInput.safeParse(args)
  if (!parsed.success) {
    record(400)
    return problemFailure(`${SCRIPT_RUN} needs { source, language?, input?, operations?, timeoutSeconds? }: ${parsed.error.message}`, 400, 'VALIDATION_ERROR')
  }
  const declared = declaredOperations(ctx.principal, parsed.data.operations ?? [])
  if (typeof declared === 'string') {
    record(400)
    return problemFailure(declared, 400, 'VALIDATION_ERROR')
  }
  const calls: ScriptCall[] = []
  try {
    const answered = await run(url, parsed.data, declared, answerer(ctx, declared, calls))
    if (answered.status === 400) {
      record(400)
      const error = isRecord(answered.body) && typeof answered.body.error === 'string' ? answered.body.error : 'bad request'
      return problemFailure(`The runner refused the script: ${error}`, 400, 'VALIDATION_ERROR')
    }
    if (answered.status !== 200) {
      record(503)
      return problemFailure('The code runner is busy. Try again in a minute.', 503, 'UNAVAILABLE')
    }
    record(200)
    return scriptResult(runnerBody(answered.body), calls)
  } catch (error) {
    if (!(error instanceof RunnerUnavailable)) console.error('[mcp] script-run failed', error)
    record(503)
    return problemFailure('The code runner could not be reached. Try again in a minute.', 503, 'UNAVAILABLE')
  }
}

function run(url: string, input: ScriptInput, declared: ReadonlyMap<string, string>, answer: CallAnswer) {
  const timeoutMs = (input.timeoutSeconds ?? SCRIPT_LIMITS.defaultSeconds) * 1000
  const payload = {
    source: input.source,
    language: input.language ?? 'ts',
    input: input.input ?? null,
    files: [],
    timeoutMs,
    tools: [...declared.keys()],
  }
  return runUntilFree(socketUrl(url), payload, answer, timeoutMs + 30_000)
}
