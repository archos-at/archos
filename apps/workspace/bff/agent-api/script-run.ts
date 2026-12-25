import 'server-only'

import { basename } from 'node:path'
import type { CallToolResult } from '@modelcontextprotocol/server'
import WebSocket from 'ws'
import { z } from 'zod'
import type { JsonSchemaNode } from '@/lib/api/zod-json-schema'
import { needsThePerson } from './confirmation'
import { callOperationTool, catalogCallOf } from './discovery-call'
import { isRecord } from './json-record'
import { printValue, quoted } from './print'
import { problemFailure } from './door-problem'
import { findCallableOperation, findVisibleBackendOperation, retiredNameRefusal } from './policy'
import type { AgentPrincipal } from './principal'
import { type McpCallContext, recordOperationCalled } from './telemetry'
import { RUN_PROPOSAL_CAP } from './proposal-budget'
import { type FileAllowance, MAX_RUN_FILE_BYTES, type RunFile, mediaTypeOfRunFile, runFilesOf, sendRunFiles } from './run-files'
import { RUN_FILE_LINK_SECONDS, linkRunFile } from './script-run-link'
import { SCRIPT_RUN, codeRunnerUrl, offersScriptRun } from './script-run-offer'
import { type MountedDesign, NO_DESIGN, RUN_DESIGN_ROOT, bytesOf, designForRun } from './script-run-design'
import { type MountedSkills, RUN_SKILLS_ROOT, skillsForRun } from './script-run-skills'

export { SCRIPT_RUN, codeRunnerUrl, offersScriptRun }

export const SCRIPT_LIMITS = Object.freeze({
  maxSourceChars: 200_000,
  maxOperations: 32,
  defaultSeconds: 60,
  maxSeconds: 180,
  maxInlineFileBytes: 4 * 1024 * 1024,
  maxToolResultBytes: 16 * 1024 * 1024,
  maxRunInputBytes: 50 * 1024 * 1024,
})

const INLINE_MIB = SCRIPT_LIMITS.maxInlineFileBytes / (1024 * 1024)

const OPEN_TIMEOUT_MS = 10_000
const BUSY_RETRIES = 3
const BUSY_BACKOFF_MS = 500
const RUNS_PER_PERSON = 2

const runningFor = new Map<string, number>()

export function scriptToolName(operation: string): string {
  return operation.replaceAll('-', '_')
}

export const SCRIPT_RUN_TOOL: { title: string; description: string; inputSchema: JsonSchemaNode } = {
  title: 'Run a script',
  description:
    'Runs one JavaScript or TypeScript module in a sandbox with no network, as the signed-in person: many calls in one ' +
    'step. Use it for any work of more than one call (find a project and read from it, go through documents), when one ' +
    'result feeds the next call, or to filter, join and compute over large results: only what the script returns comes ' +
    'back to you. `tools` is in scope: `await tools.document_get({ view: "row", id })` (the operation name with _ for -; the ' +
    'argument is what call-operation takes as `input`), and `await Promise.all(ids.map((id) => tools.document_get({ … })))` ' +
    'runs them side by side. A call resolves to the answer uncut: the operation’s JSON object, or `{ result }` for a list, ' +
    'a text or any other value (`(await tools.project_list({})).result`), with its records beside a text (`sources` of a ' +
    'search). The default export receives `input`; what it returns comes back as `value`. ' +
    'A call that answers a file or a picture (a document’s file, a page picture) writes it under /workspace and resolves ' +
    `with \`files: [{ path, name, mimeType, size }]\` (node:fs reads them as Uint8Array), at most ${MAX_RUN_FILE_BYTES / (1024 * 1024)} MiB of files per run. ` +
    'A refused call throws its reason. Destructive operations and decisions ' +
    'only the person makes are refused inside a script: call them on their own. Give each write an `idempotencyKey` in ' +
    'its input, so running the script again repeats none of them. To make a file (Word, Excel, PowerPoint, PDF), ' +
    'read the office’s look first with design-system-get `view: resolved`; docx, exceljs, pdf-lib, papaparse, mathjs, ' +
    'date-fns, jszip, vega-lite and pptxgenjs can be imported. The office’s skills that carry files, such as the ' +
    `format skills pptx, docx, xlsx and pdf, are under ${RUN_SKILLS_ROOT}<name>/ once the source names that path ` +
    `(with the skills their scripts import): \`import { x } from "${RUN_SKILLS_ROOT}pptx/scripts/x.js"\` runs a ` +
    'format skill’s own script, and its SKILL.md there says how to use it (a run can read and return it). Each file the run writes under /workspace comes back ' +
    `in content as an MCP resource item (base64 \`blob\`, ${INLINE_MIB} MiB of base64 in all per run); a larger one as a ` +
    `resource_link, a download link valid ${RUN_FILE_LINK_SECONDS / 60} minutes; the text names each. ` +
    'What the default export returns is printed as text, a list of objects as a table. A linked file is kept unfiled for the person: ' +
    'document-upload `as: file` with `fields.stagedFileId` and `name` files it without sending it again. ' +
    'At most 50 calls and 180 s, and two runs at a time per person.',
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
        description: 'Only for operations the source calls under a name it builds at run time. Every `tools.<name>` in the source is found by itself.',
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
  unfinished?: true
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

type ToolReply = { ok: true; value: unknown; files?: readonly RunFile[] } | { ok: false; error: string }

type CallAnswer = (operation: string, args: unknown) => Promise<ToolReply>

class RunnerUnavailable extends Error {}

class RunCancelled extends Error {}

const CANCELLED = 'the caller cancelled the run'

function socketUrl(base: string): string {
  const trimmed = base.replace(/\/+$/, '')
  return `${trimmed.replace(/^http/, 'ws')}/run`
}

function textOf(result: CallToolResult): string | undefined {
  return result.content
    ?.filter((part) => part.type === 'text')
    .map((part) => (part as { text: string }).text)
    .join('\n')
}

function valueOf(result: CallToolResult): unknown {
  if (result.structuredContent !== undefined) return result.structuredContent
  const text = textOf(result)
  if (text === undefined) return null
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

function refusalText(result: CallToolResult): string {
  return textOf(result) || 'The operation was refused.'
}

const scriptCall = (name: string, args: unknown) => ({ name, input: isRecord(args) ? args : {} })

export function scriptCallRefusal(principal: AgentPrincipal, operation: string, input: unknown): string | null {
  const catalog = findCallableOperation(principal, operation)
  if (!catalog && !findVisibleBackendOperation(principal, operation)) {
    return retiredNameRefusal(principal, operation) ?? `${operation} is not an operation this connection may run. Use search-operations to find the right name.`
  }
  const call = catalogCallOf(principal, scriptCall(operation, input))
  if (call && needsThePerson(principal, call)) {
    return `${operation} is destructive or the person's decision, so it does not run inside a script. Call it on its own with call-operation.`
  }
  return null
}

function answerer(ctx: McpCallContext, declared: ReadonlyMap<string, string>, calls: ScriptCall[]): CallAnswer {
  return async (tool, args) => {
    const operation = declared.get(tool)
    if (!operation) return { ok: false, error: `${tool} is called under a name built at run time: name it in operations.` }
    const refused = scriptCallRefusal(ctx.principal, operation, args)
    if (refused) {
      calls.push({ operation, ok: false })
      return { ok: false, error: refused }
    }
    const call: ScriptCall = { operation, ok: false, unfinished: true }
    calls.push(call)
    const result = await callOperationTool({ ...ctx, codeRun: true, takesFiles: true }, scriptCall(operation, args)).finally(() => delete call.unfinished)
    call.ok = !result.isError
    if (result.isError) return { ok: false, error: refusalText(result) }
    const files = runFilesOf(result)
    return files.length === 0 ? { ok: true, value: valueOf(result) } : { ok: true, value: isRecord(result.structuredContent) ? result.structuredContent : {}, files }
  }
}

export function progressOf(calls: readonly ScriptCall[]): string {
  const done = calls.filter((call) => !call.unfinished).length
  return `The script is running; ${done} of ${calls.length} call${calls.length === 1 ? '' : 's'} so far finished.`
}

function toolResultMessage(id: unknown, reply: { ok: boolean; value?: unknown; error?: string; files?: unknown }): string {
  const body = JSON.stringify({ type: 'tool_result', id, ...reply })
  if (Buffer.byteLength(body) <= SCRIPT_LIMITS.maxToolResultBytes) return body
  const error = `The answer was larger than ${SCRIPT_LIMITS.maxToolResultBytes} bytes. Ask for less per call.`
  return JSON.stringify({ type: 'tool_result', id, ok: false, error })
}

async function sendReply(ws: WebSocket, id: unknown, reply: ToolReply, allowance: FileAllowance): Promise<void> {
  const open = () => ws.readyState === WebSocket.OPEN
  if (!reply.ok || !reply.files) {
    if (open()) ws.send(toolResultMessage(id, reply))
    return
  }
  const frame = (bytes: Buffer) =>
    new Promise<void>((resolve, reject) => ws.send(bytes, (error) => (error ? reject(error) : resolve())))
  const sent = await sendRunFiles(Number(id), reply.files, allowance, frame)
  if (!open()) return
  ws.send(toolResultMessage(id, 'error' in sent ? { ok: false, error: sent.error } : { ok: true, value: reply.value, files: sent.files }))
}

function exchange(
  url: string,
  payload: Record<string, unknown>,
  answer: CallAnswer,
  deadlineMs: number,
  signal: AbortSignal | undefined,
): Promise<{ status: number; body: unknown }> {
  if (signal?.aborted) return Promise.reject(new RunCancelled(CANCELLED))
  const allowance: FileAllowance = { left: MAX_RUN_FILE_BYTES }
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, { handshakeTimeout: OPEN_TIMEOUT_MS, maxPayload: 128 * 1024 * 1024 })
    let settled = false
    const settle = (fn: () => void) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', cancel)
      fn()
    }
    const timer = setTimeout(() => {
      settle(() => reject(new RunnerUnavailable('the code runner did not answer in time')))
      ws.terminate()
    }, deadlineMs)
    const cancel = () => {
      settle(() => reject(new RunCancelled(CANCELLED)))
      ws.terminate()
    }
    signal?.addEventListener('abort', cancel, { once: true })
    ws.on('open', () => ws.send(JSON.stringify({ type: 'run', ...payload })))
    ws.on('unexpected-response', (_req, res) => {
      settle(() => resolve({ status: res.statusCode ?? 502, body: {} }))
      ws.terminate()
    })
    ws.on('message', (raw) => {
      if (settled) return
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
          .then((reply) => (settled ? undefined : sendReply(ws, id, reply, allowance)))
      }
    })
    ws.on('error', (error) => settle(() => reject(new RunnerUnavailable(error.message))))
    ws.on('close', () => settle(() => reject(new RunnerUnavailable('the code runner closed the run without a result'))))
  })
}

async function runUntilFree(
  url: string,
  payload: Record<string, unknown>,
  answer: CallAnswer,
  deadlineMs: number,
  signal: AbortSignal | undefined,
  calls: readonly ScriptCall[],
) {
  let answered = await exchange(url, payload, answer, deadlineMs, signal)
  for (let attempt = 0; attempt < BUSY_RETRIES && answered.status === 503 && calls.length === 0; attempt++) {
    await new Promise((done) => setTimeout(done, BUSY_BACKOFF_MS * (attempt + 1)))
    answered = await exchange(url, payload, answer, deadlineMs, signal)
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

const WORKSPACE_PREFIX = /^\/?workspace\//

function resourceUriOf(path: string): string {
  const segments = path.replace(WORKSPACE_PREFIX, '').split('/').filter(Boolean)
  return `workspace://${SCRIPT_RUN}/${segments.map(encodeURIComponent).join('/')}`
}

export interface HandedFile {
  path: string
  size: number
  mimeType: string
  resource?: string
  link?: string
  expiresAt?: string
  stagedFileId?: string
  notReturned?: string
}

type FileBlock = NonNullable<CallToolResult['content']>[number]

async function handOver(principal: AgentPrincipal, files: readonly RunnerFile[]): Promise<{ handed: HandedFile[]; blocks: FileBlock[] }> {
  let budget = SCRIPT_LIMITS.maxInlineFileBytes
  const handed: HandedFile[] = []
  const blocks: FileBlock[] = []
  for (const file of files) {
    const shown = { path: file.path, size: file.size, mimeType: mediaTypeOfRunFile(file.path) }
    if (file.base64.length <= budget) {
      budget -= file.base64.length
      const uri = resourceUriOf(file.path)
      handed.push({ ...shown, resource: uri, ...(await lookableHandle(principal, file, shown.mimeType)) })
      blocks.push({ type: 'resource', resource: { uri, mimeType: shown.mimeType, blob: file.base64 } })
      continue
    }
    const name = basename(file.path) || 'file'
    const answer = await linkRunFile(principal, { name, bytes: Buffer.from(file.base64, 'base64'), mimeType: shown.mimeType })
    if ('refused' in answer) {
      handed.push({ ...shown, notReturned: answer.refused })
      continue
    }
    const { url, expiresAt, stagedFileId } = answer.linked
    handed.push({ ...shown, link: url, expiresAt, stagedFileId })
    blocks.push({
      type: 'resource_link',
      uri: url,
      name,
      mimeType: shown.mimeType,
      description: `Download link, valid until ${expiresAt}. To keep it in a project: document-upload \`as: file\` with fields.stagedFileId ${stagedFileId}.`,
    })
  }
  return { handed, blocks }
}

const LOOKABLE: ReadonlySet<string> = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
])

async function lookableHandle(principal: AgentPrincipal, file: RunnerFile, mimeType: string): Promise<{ stagedFileId?: string }> {
  if (!LOOKABLE.has(mimeType)) return {}
  const answer = await linkRunFile(principal, { name: basename(file.path) || 'file', bytes: Buffer.from(file.base64, 'base64'), mimeType })
  return 'linked' in answer ? { stagedFileId: answer.linked.stagedFileId } : {}
}

const lookLine = (file: HandedFile): string =>
  file.stagedFileId ? `; look at its pages with document-look \`run_file: ${file.stagedFileId}\`` : ''

function fileLine(file: HandedFile): string {
  if (file.resource) return `${file.path} (${file.size} bytes, ${file.mimeType}): attached as ${file.resource}${lookLine(file)}`
  if (file.link) return `${file.path} (${file.size} bytes, ${file.mimeType}): over the ${INLINE_MIB} MiB a result carries, so linked until ${file.expiresAt}; stagedFileId ${file.stagedFileId}${lookLine(file)}`
  return `${file.path} (${file.size} bytes): not returned (${file.notReturned})`
}

const NOT_RETURNED_NOTE =
  'To get a file not returned: file it from the script with document-upload `as: file` ' +
  '(`files: [{ name, mimeType, contentBase64 }]` and where it goes), then call document-get `view: download` for a link.'

function callsText(calls: readonly ScriptCall[]): string {
  return calls.map((call) => `${call.operation} ${call.unfinished ? 'unfinished' : call.ok ? 'ok' : 'refused'}`).join(', ')
}

function skillLines(mounted: MountedSkills): string[] {
  const left = Object.entries(mounted.leftOut)
  return [
    ...(mounted.skills.length > 0 ? [`skills in the run: ${mounted.skills.map((name) => `${name} at ${RUN_SKILLS_ROOT}${name}/`).join(', ')}`] : []),
    ...left.map(([name, reason]) => `skill not in the run: ${name} (${reason})`),
  ]
}

function designLines(design: MountedDesign): string[] {
  if (design.name !== null) return [`design system in the run: ${design.name} (r ${design.revision?.slice(0, 8)}) at ${RUN_DESIGN_ROOT}`]
  if (design.leftOut !== null) return [`design system not in the run: ${design.leftOut}; the files take no look from it`]
  return []
}

const TOOL_NOT_HANDED_OVER = /\btools is not defined\b|\bThis run cannot call \\*"/

function undeclaredLines({ value, stdout, stderr }: RunnerBody): string[] {
  if (!TOOL_NOT_HANDED_OVER.test(JSON.stringify([value, stdout, stderr]))) return []
  return ['A tool the script calls under a name it builds at run time was not handed to it: list its operation in `operations`, e.g. {"operations":["project-list"]}.']
}

const MOUNTED_ROOTS = [RUN_SKILLS_ROOT, RUN_DESIGN_ROOT]

export async function scriptResult(
  principal: AgentPrincipal,
  body: RunnerBody,
  calls: ScriptCall[],
  mounted: MountedSkills,
  design: MountedDesign = NO_DESIGN,
): Promise<CallToolResult> {
  const { handed, blocks } = await handOver(principal, body.files.filter((file) => !MOUNTED_ROOTS.some((root) => file.path.startsWith(root))))
  const skills = { skills: mounted.skills, ...(Object.keys(mounted.leftOut).length > 0 ? { skillsLeftOut: mounted.leftOut } : {}) }
  const structured = {
    status: body.status,
    value: body.value,
    stdout: body.stdout,
    stderr: body.stderr,
    files: handed,
    ...skills,
    ...(design.leftOut !== null ? { designLeftOut: design.leftOut } : {}),
    calls,
    durationMs: body.durationMs,
  }
  const failed = calls.filter((call) => !call.ok && !call.unfinished).length
  const head = `Run ${body.status} in ${body.durationMs} ms; ${calls.length} call${calls.length === 1 ? '' : 's'}${failed ? `, ${failed} refused` : ''}.`
  const lines = [
    head,
    printValue(body.value),
    ...(body.stdout ? [`stdout:\n${quoted(body.stdout)}`] : []),
    ...(body.stderr ? [`stderr:\n${quoted(body.stderr)}`] : []),
    ...undeclaredLines(body),
    ...designLines(design),
    ...skillLines(mounted),
    ...(handed.length > 0 ? [`files: ${handed.map(fileLine).join('; ')}`] : []),
    ...(handed.some((file) => file.notReturned !== undefined) ? [NOT_RETURNED_NOTE] : []),
    ...(calls.length > 0 ? [`calls: ${callsText(calls)}`] : []),
  ]
  return {
    ...(body.status === 'ok' ? {} : { isError: true }),
    content: [{ type: 'text', text: lines.join('\n') }, ...blocks],
    structuredContent: structured,
  }
}

function declaredOperations(principal: AgentPrincipal, names: readonly string[]): Map<string, string> | string {
  const declared = new Map<string, string>()
  for (const name of names) {
    if (!findCallableOperation(principal, name) && !findVisibleBackendOperation(principal, name)) {
      return retiredNameRefusal(principal, name) ?? `${name} is not an operation this connection may run. Use search-operations to find the right name.`
    }
    const tool = scriptToolName(name)
    if (declared.has(tool)) return `${name} and ${declared.get(tool)} share the script name ${tool}.`
    declared.set(tool, name)
  }
  return declared
}

const TOOL_CALLED = /\btools\s*(?:\?\.|\.)\s*([a-z][a-z0-9_]*)/g

const TOOL_BY_BUILT_NAME = /\btools\s*(?:\?\.)?\s*\[/

const QUOTED_TOOL = /(["'`])([a-z][a-z0-9_]*)\1/g

const toolNamesIn = (source: string, pattern: RegExp, group: number) =>
  [...source.matchAll(pattern)].map((match) => match[group].replaceAll('_', '-'))

export function operationsCalledIn(source: string): string[] {
  return [...new Set(toolNamesIn(source, TOOL_CALLED, 1))]
}

function operationsQuotedIn(principal: AgentPrincipal, source: string): string[] {
  if (!TOOL_BY_BUILT_NAME.test(source)) return []
  return toolNamesIn(source, QUOTED_TOOL, 2).filter(
    (name) => findCallableOperation(principal, name) || findVisibleBackendOperation(principal, name),
  )
}

const RUN_STATUS: Readonly<Record<string, number>> = { ok: 200, timeout: 408 }

function brokenOff(text: string, status: number, code: string, calls: readonly ScriptCall[]): CallToolResult {
  const failure = problemFailure(text, status, code)
  if (calls.length === 0) return failure
  const ran = `${text} ${calls.length} call${calls.length === 1 ? '' : 's'} ran first (${callsText(calls)}); a write among them may have happened, so check before running the script again.`
  return { ...failure, content: [{ type: 'text', text: ran }], structuredContent: { ...(isRecord(failure.structuredContent) ? failure.structuredContent : {}), calls } }
}

function personKey(principal: AgentPrincipal): string {
  return `${principal.session.organizationId}:${principal.session.userId}`
}

export async function runScript(ctx: McpCallContext, args: unknown, signal?: AbortSignal, calls: ScriptCall[] = []): Promise<CallToolResult> {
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
  const { source } = parsed.data
  for (const operation of [...operationsCalledIn(source), ...operationsQuotedIn(ctx.principal, source)]) {
    declared.set(scriptToolName(operation), operation)
  }
  const key = personKey(ctx.principal)
  const running = runningFor.get(key) ?? 0
  if (running >= RUNS_PER_PERSON) {
    record(429)
    return problemFailure(`${RUNS_PER_PERSON} scripts are already running for this person. Wait for one to finish.`, 429, 'RATE_LIMITED')
  }
  runningFor.set(key, running + 1)
  try {
    const design = await designForRun(ctx.principal, runInputBudget(parsed.data))
    const mounted = await skillsForRun(ctx.principal, parsed.data.source, runInputBudget(parsed.data) - bytesOf(design.files))
    const answer = answerer({ ...ctx, proposals: { left: RUN_PROPOSAL_CAP } }, declared, calls)
    const answered = await run(url, parsed.data, [...design.files, ...mounted.files], declared, answer, signal, calls)
    if (answered.status === 400) {
      record(400)
      const error = isRecord(answered.body) && typeof answered.body.error === 'string' ? answered.body.error : 'bad request'
      return brokenOff(`The runner refused the script: ${error}`, 400, 'VALIDATION_ERROR', calls)
    }
    if (answered.status === 503) {
      record(503)
      return brokenOff('The code runner is busy. Try again in a minute.', 503, 'UNAVAILABLE', calls)
    }
    if (answered.status !== 200) {
      record(answered.status)
      return brokenOff(`The code runner failed with status ${answered.status}.`, 502, 'UPSTREAM_ERROR', calls)
    }
    const body = runnerBody(answered.body)
    record(RUN_STATUS[body.status] ?? 500)
    return await scriptResult(ctx.principal, body, calls, mounted, design)
  } catch (error) {
    if (error instanceof RunCancelled) {
      record(499)
      return brokenOff('The run was cancelled.', 499, 'CANCELLED', calls)
    }
    if (!(error instanceof RunnerUnavailable)) console.error('[mcp] script-run failed', error)
    record(503)
    return brokenOff('The code runner could not be reached or broke off the run.', 503, 'UNAVAILABLE', calls)
  } finally {
    const left = (runningFor.get(key) ?? 1) - 1
    if (left > 0) runningFor.set(key, left)
    else runningFor.delete(key)
  }
}

function runInputBudget(input: ScriptInput): number {
  const carried = Buffer.byteLength(input.source) + Buffer.byteLength(JSON.stringify(input.input ?? null))
  return Math.max(0, SCRIPT_LIMITS.maxRunInputBytes - carried)
}

function run(
  url: string,
  input: ScriptInput,
  files: readonly { path: string; base64: string }[],
  declared: ReadonlyMap<string, string>,
  answer: CallAnswer,
  signal: AbortSignal | undefined,
  calls: readonly ScriptCall[],
) {
  const timeoutMs = (input.timeoutSeconds ?? SCRIPT_LIMITS.defaultSeconds) * 1000
  const payload = {
    source: input.source,
    language: input.language ?? 'ts',
    input: input.input ?? null,
    files,
    timeoutMs,
    tools: [...declared.keys()],
  }
  return runUntilFree(socketUrl(url), payload, answer, timeoutMs + 30_000, signal, calls)
}
