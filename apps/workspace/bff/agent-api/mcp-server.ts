import 'server-only'

import type { BackendOperation } from './backend-operations'
import {
  type AuthInfo,
  CLIENT_CAPABILITIES_META_KEY,
  McpServer,
  ProtocolError,
  TRACEPARENT_META_KEY,
  type ServerEventBus,
  WebStandardStreamableHTTPServerTransport,
  createMcpHandler,
  isLegacyRequest,
} from '@modelcontextprotocol/server'
import type {
  CallToolResult,
  InputRequiredResult,
  ServerContext,
  ToolAnnotations,
} from '@modelcontextprotocol/server'
import { recordingRefusals, refusedCall, refusedTool } from './argument-refusal'
import { confirmThenRun, confirmationFor } from './confirmation'
import type { OperationInput } from './dispatch'
import {
  type MetaToolName,
  type MetaTool,
  callOperationMetaTool,
  callOperationTool,
  catalogCallOf,
  codeRunOf,
  describeOperation,
  inputSchemaOf,
  metaToolsFor,
  reportMissingOperation,
  runOperation,
  runRoute,
  searchOperations,
  takesOneCallTool,
} from './discovery'
import { type AgentOperation, annotationsOf } from './operation'
import { CALL_TOOLS } from './operation-class'
import { type AgentDoor, doorOfPrincipal } from './policy'
import type { AgentPrincipal } from './principal'
import { GLOSSARY_URI, GUIDE_URI, offersDoorGuide, offersInboxResource, offersListening, readableUris, registerDoorGuide } from './door'
import { DoorEventBus, listeningAs } from './door/event-bus'
import { withinOpenStreams } from './door/open-streams'
import { inboxEvents } from './door/inbox-events'
import { offersNativeSkills, officeSkills } from './door/skills'
import { asksForTasks, jsonRpcError, serveTaskListen } from './door/task-listen'
import { DOOR_CACHE_HINTS } from './door/cache-hints'
import { CAPABILITY_LIST } from './door/capability-list'
import { OFFICE_SERVER_NAME, PLATFORM_SERVER_NAME } from './server-name'
import { META_TOOL_ICONS, serverIcons } from './icons'
import { forReader } from './reader'
import { PRESSES_META_KEY } from './records-meta'
import { reportingProgress } from './progress'
import { ASK_PERSON_INSTRUCTION, registerAskPerson } from './ask-person'
import { SCRIPT_READ, SCRIPT_RUN, SCRIPT_RUN_TOOL, type ScriptCall, offersScriptRun, progressOf, runScript } from './script-run'
import { namingOneTool } from './call-text'
import { SCRIPT_READ_TOOL } from './script-read'
import { configuredAppOrigin } from '@/lib/app-origin'
import { isFileServerEnabled } from '@/lib/authz/feature-flags'
import { PRODUCT_NAME } from '@/lib/brand'
import { offersRunTasks } from './run-tasks'
import { runAsTask } from './script-tasks'
import { TASKS_EXTENSION, askCreateInputOf, declaresTasks, offersTasks, registerTasks, runAskCreate } from './ask-calls'
import { registerAppTool } from '@modelcontextprotocol/ext-apps/server'
import { UI_EXTENSION, appHostOf, offersAppViews, offersPresses, registerAppViews, viewMetaOf, viewToolNoteOf } from './mcp-apps'
import type { McpCallContext, McpProtocol } from './telemetry'

import { IDEMPOTENCY_KEY_DESCRIPTION } from './door-idempotency'
import { ONBOARDING_GUIDE_URI, offersOnboardingGuide, registerOnboardingGuide } from './door/platform-guide'

export const MCP_INSTRUCTIONS = [
  `${PRODUCT_NAME} is the workspace for architects: a planning office runs its projects and processes in it, and ${PRODUCT_NAME}, the agent, is a colleague in that office.`,
  'Through this server you act for the signed-in person, with their rights.',
  `${GUIDE_URI} says how the workspace fits together, ${GLOSSARY_URI} what the office’s German words mean.`,
  'project-list with `nameContains` finds a project, search-operations everything else.',
  'People write pages here. A Notion page moves over as a page, never a file: document-upload `as: page` with the text as it came.',
  "Skills (office procedures; PowerPoint, Word, Excel, PDF) are at skill://<name>/SKILL.md, or skill-get `view: search`: load the one for the work.",
  'Ask the person before a destructive operation. If nothing fits, say so and call report-missing-operation.',
  'Every write takes a top-level `idempotencyKey`, a fresh UUID per intended write; the same call with the same key changes nothing.',
].join(' ') + `\n\n${CAPABILITY_LIST}`

export const OFFICE_SERVER_INSTRUCTION = 'Most of a project lies on the office’s own server: `tools.files_browse({ projectId, path: "/server/", how: "grep", pattern })`. An answer links the file it found there and copies nothing; document-upload `as: server` copies one into the project when the person wants it there.'

export const CODE_MODE_FIRST = `More than one call? Write one ${SCRIPT_READ} or ${SCRIPT_RUN} script.`

export const PLATFORM_MCP_INSTRUCTIONS = [
  `This is the ${PRODUCT_NAME} platform console: the platform operator runs ${PRODUCT_NAME} for every planning office here, and you act for a platform operator with exactly the platform permissions they hold.`,
  'Settings, prices, models and the base knowledge corpus here apply to every organization at once; nothing of an office\'s own workspace is here.',
  'Nor is anything an office wrote (conversations, product feedback, lessons), with one exception: a vote on an answer opens that turn, so the platform-answer-feedback operations read each rated question, answer, reason, note and trace link, across every office. Nothing else of a conversation is reachable.',
  'Start with platform-overview-get for the organizations, then search-operations to find what you need and run it with the tool it names (describe-operation shows an input you do not know).',
  'Ask the person before every destructive operation: here one reaches every tenant. The exception is a confirmation they told you they handed over (Platform → Agents: fleet models, reasoning and retrieval, or publishing approved knowledge): run that without asking, and tell them afterwards what changed. If nothing fits, say so and call report-missing-operation.',
  `To onboard a country's knowledge, read the resource ${ONBOARDING_GUIDE_URI} first.`,
  IDEMPOTENCY_KEY_DESCRIPTION,
  'A refusal names its reason, its HTTP status and its code.',
].join(' ')

const offersOfficeServer = (principal: AgentPrincipal): boolean => doorOfPrincipal(principal) === 'office' && isFileServerEnabled(principal.session)

const SERVER_IDENTITY: Readonly<Record<AgentDoor, { name: string; title: string; instructions: string }>> = {
  office: { name: OFFICE_SERVER_NAME, title: PRODUCT_NAME, instructions: MCP_INSTRUCTIONS },
  platform: { name: PLATFORM_SERVER_NAME, title: `${PRODUCT_NAME} platform`, instructions: PLATFORM_MCP_INSTRUCTIONS },
}

const ALWAYS_LOAD_META = { 'anthropic/alwaysLoad': true } as const


const isBackend = (op: AgentOperation | BackendOperation): op is BackendOperation => 'tool' in op

const operationSchemas = new Map<string, object>()

function operationSchema(op: AgentOperation | BackendOperation): object {
  let schema = operationSchemas.get(op.name)
  if (!schema) {
    schema = (isBackend(op) ? op.inputSchema : inputSchemaOf(op)) as object
    operationSchemas.set(op.name, schema)
  }
  return schema
}

export function listedAnnotations(annotations: ToolAnnotations): ToolAnnotations {
  const { readOnlyHint, destructiveHint, idempotentHint, openWorldHint } = annotations
  if (readOnlyHint) return { readOnlyHint: true, openWorldHint: openWorldHint ?? true }
  return {
    destructiveHint: destructiveHint ?? true,
    ...(idempotentHint ? { idempotentHint: true } : {}),
    openWorldHint: openWorldHint ?? true,
  }
}

type ToolAnswer = CallToolResult | InputRequiredResult | Promise<CallToolResult | InputRequiredResult>

function callOperationFor(ctx: McpCallContext, args: unknown, req: ServerContext, era: McpEra): ToolAnswer {
  const call = typeof args === 'object' && args !== null ? (args as { name?: unknown; input?: unknown }) : {}
  const ask = era === 'modern' && (ctx.only ?? 'change') === 'change' ? askCreateInputOf(call.name, call.input) : null
  if (ask) return runAskCreate(ctx, ask, req)
  const callCtx = { ...ctx, answersRunsAsTasks: era === 'modern' && declaresTasks(req) && offersRunTasks(ctx.principal) }
  const run = () => confirmThenRun(callCtx, req, catalogCallOf(ctx.principal, args), (runCtx) => callOperationTool(runCtx, args))
  return era === 'modern' ? reportingProgress(req, () => `${String(call.name)} is still running.`, run) : run()
}

/** The follow-up calls printed in an answer name a tool this connection lists. */
function naming<T>(ctx: McpCallContext, run: () => T): T {
  return takesOneCallTool(ctx.principal) ? namingOneTool(run) : run()
}

/** Without a session the transport never learns that the caller hung up; the request itself does. */
const givenUp = (ctx: McpCallContext, req: ServerContext): AbortSignal => (ctx.signal ? AbortSignal.any([ctx.signal, req.mcpReq.signal]) : req.mcpReq.signal)

function registerMetaTools(server: McpServer, ctx: McpCallContext, era: McpEra, retiredCall: boolean): void {
  const handlers: Record<MetaToolName, (callCtx: McpCallContext, args: unknown, req: ServerContext) => ToolAnswer> = {
    'search-operations': searchOperations,
    'describe-operation': describeOperation,
    'call-operation': (callCtx, args, req) => callOperationFor(callCtx, args, req, era),
    'read-operation': (callCtx, args, req) => callOperationFor({ ...callCtx, only: 'read' }, args, req, era),
    'change-operation': (callCtx, args, req) => callOperationFor({ ...callCtx, only: 'change' }, args, req, era),
    'delete-operation': (callCtx, args, req) => callOperationFor({ ...callCtx, only: 'delete' }, args, req, era),
    'report-missing-operation': reportMissingOperation,
  }
  const tools = metaToolsFor(ctx.principal)
  if (retiredCall && !takesOneCallTool(ctx.principal)) tools['call-operation'] = callOperationMetaTool()
  for (const [name, tool] of Object.entries(tools) as [MetaToolName, MetaTool][]) {
    server.registerTool(
      name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: recordingRefusals(ctx, tool.inputSchema, name === 'call-operation' ? refusedCall(ctx) : refusedTool(name)),
        icons: META_TOOL_ICONS[name],
        annotations: {
          readOnlyHint: tool.readOnly,
          destructiveHint: !tool.readOnly && CALL_TOOLS.has(name),
          idempotentHint: tool.readOnly,
          openWorldHint: false,
        },
        _meta: ALWAYS_LOAD_META,
      },
      async (args: unknown, req: ServerContext) => {
        const callCtx = { ...codeRunOf(ctx, req.mcpReq._meta), signal: givenUp(ctx, req) }
        return naming(ctx, async () => forReader(callCtx, await handlers[name](callCtx, args, req)))
      },
    )
  }
  registerScriptRun(server, ctx, era)
}

function registerScriptRun(server: McpServer, ctx: McpCallContext, era: McpEra): void {
  if (!offersScriptRun(ctx.principal)) return
  const scripts = [
    { name: SCRIPT_READ, tool: SCRIPT_READ_TOOL, readOnly: true, only: { only: 'read' as const } },
    { name: SCRIPT_RUN, tool: SCRIPT_RUN_TOOL, readOnly: false, only: {} },
  ]
  for (const { name, tool, readOnly, only } of scripts) {
    server.registerTool(
      name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: recordingRefusals(ctx, SCRIPT_RUN_TOOL.inputSchema, refusedTool(name)),
        annotations: { readOnlyHint: readOnly, destructiveHint: false, idempotentHint: readOnly, openWorldHint: false },
        _meta: ALWAYS_LOAD_META,
      },
      async (args: unknown, req: ServerContext) => {
        const calls: ScriptCall[] = []
        const scriptCtx = { ...ctx, ...only }
        const run = async (signal: AbortSignal) => forReader(codeRunOf(ctx, req.mcpReq._meta), await runScript(scriptCtx, args, signal, calls))
        const message = () => progressOf(calls)
        if (era === 'legacy') return run(req.mcpReq.signal)
        if (declaresTasks(req)) return runAsTask(ctx.principal, req, run, message)
        return reportingProgress(req, message, () => run(req.mcpReq.signal))
      },
    )
  }
}

function sayingPresses<T extends { _meta?: Record<string, unknown> }>(ctx: McpCallContext, answer: T): T {
  return offersPresses(ctx) ? answer : { ...answer, _meta: { ...answer._meta, [PRESSES_META_KEY]: false } }
}

function registerOperationTool(server: McpServer, ctx: McpCallContext, op: AgentOperation | BackendOperation): void {
  const view = viewMetaOf(ctx, op.name)
  const config = {
    title: op.summary,
    description: view ? op.description + viewToolNoteOf(op.name) : op.description,
    inputSchema: recordingRefusals(ctx, operationSchema(op), refusedTool(op.name, op.domain)),
    annotations: listedAnnotations(isBackend(op) ? op.annotations : annotationsOf(op)),
    ...(view ? { _meta: view } : {}),
  }
  const handler = async (args: unknown, req: ServerContext) => {
    const input = (args ?? {}) as OperationInput
    const answer = await naming(ctx, () => confirmThenRun({ ...ctx, signal: givenUp(ctx, req) }, req, { operation: op.name, input }, (runCtx) => (isBackend(op) ? runOperation(runCtx, op.name, input) : runRoute(runCtx, op, input))))
    return view ? sayingPresses(ctx, answer) : forReader(ctx, answer)
  }
  if (view) registerAppTool(server, op.name, { ...config, _meta: view }, handler)
  else server.registerTool(op.name, config, handler)
}

export type McpEra = 'modern' | 'legacy'

function capabilitiesFor(ctx: McpCallContext, era: McpEra) {
  const live = era === 'modern' && offersListening(ctx)
  const tasks = era === 'modern' && offersTasks(ctx.principal)
  const apps = era === 'modern' && offersAppViews(ctx)
  const extensions = { ...(tasks ? { [TASKS_EXTENSION]: {} } : {}), ...(apps ? { [UI_EXTENSION]: {} } : {}) }
  return {
    tools: { listChanged: false },
    ...(Object.keys(extensions).length > 0 ? { extensions } : {}),
    ...(offersDoorGuide(ctx)
      ? { prompts: { listChanged: false }, resources: live ? { listChanged: true, subscribe: true } : { listChanged: false } }
      : {}),
    ...(offersOnboardingGuide(ctx) ? { resources: { listChanged: false } } : {}),
  }
}

export function buildMcpServer(
  principal: AgentPrincipal,
  era: McpEra = 'legacy',
  clientCapabilities?: unknown,
  traceparent?: string,
  retiredCall = false,
  signal?: AbortSignal,
): McpServer {
  const { name, title, instructions } = SERVER_IDENTITY[doorOfPrincipal(principal)]
  const confirmation = era === 'modern' ? confirmationFor(principal) : null
  const appHost = appHostOf(era, clientCapabilities)
  const protocol: McpProtocol = {
    era,
    tasks: era === 'modern' && declaresExtension(clientCapabilities, TASKS_EXTENSION),
    ...(traceparent ? { traceparent } : {}),
  }
  const ctx: McpCallContext = {
    principal,
    protocol,
    ...(confirmation ? { confirmation } : {}),
    appHost,
    ...(signal ? { signal } : {}),
  }
  const websiteUrl = configuredAppOrigin()
  const capabilities = capabilitiesFor(ctx, era)
  const server = new McpServer(
    { name, title, version: '1.0.0', icons: serverIcons(websiteUrl), ...(websiteUrl ? { websiteUrl } : {}) },
    {
      instructions: [offersScriptRun(principal) && CODE_MODE_FIRST, offersOfficeServer(principal) && OFFICE_SERVER_INSTRUCTION, instructions, offersPresses(ctx) && ASK_PERSON_INSTRUCTION].filter(Boolean).join('\n\n'),
      capabilities,
      cacheHints: DOOR_CACHE_HINTS,
      extensions: [
        ...(offersNativeSkills(ctx) ? [officeSkills(ctx)] : []),
        ...(era === 'modern' && offersInboxResource(ctx) ? [inboxEvents(ctx)] : []),
      ],
      ...(confirmation ? { requestState: { verify: confirmation.codec.verify } } : {}),
    },
  )
  registerMetaTools(server, ctx, era, retiredCall)
  registerDoorGuide(server, ctx)
  registerOnboardingGuide(server, ctx)
  registerAskPerson(server, ctx)
  registerAppViews(server, ctx, (op) => registerOperationTool(server, ctx, op))
  if (era === 'modern' && offersTasks(principal)) registerTasks(server, ctx)
  return server
}

export interface AgentDoorRequest {
  principal: AgentPrincipal
  clientCapabilities?: unknown
  traceparent?: string
  retiredCall?: boolean
}

function declaresExtension(capabilities: unknown, extension: string): boolean {
  if (typeof capabilities !== 'object' || capabilities === null) return false
  const extensions = (capabilities as { extensions?: unknown }).extensions
  return typeof extensions === 'object' && extensions !== null && extension in extensions
}

/** `call-operation` is listed to nobody who has the three tools, so it exists only for a request that calls it. */
function callsRetiredTool(body: unknown): boolean {
  const messages = Array.isArray(body) ? body : [body]
  return messages.some((message) => (message as { method?: unknown; params?: { name?: unknown } } | null)?.method === 'tools/call' && (message as { params?: { name?: unknown } }).params?.name === 'call-operation')
}

async function requestMetaOf(request: Request): Promise<Omit<AgentDoorRequest, 'principal'>> {
  try {
    const body = (await request.clone().json()) as { params?: { _meta?: Record<string, unknown> } }
    const meta = body?.params?._meta ?? {}
    const traceparent = meta[TRACEPARENT_META_KEY]
    return {
      clientCapabilities: meta[CLIENT_CAPABILITIES_META_KEY],
      retiredCall: callsRetiredTool(body),
      ...(typeof traceparent === 'string' ? { traceparent } : {}),
    }
  } catch {
    return {}
  }
}

const BOTH_ACCEPT_TYPES = 'application/json, text/event-stream'

function acceptingJson(request: Request): Request {
  const accept = request.headers.get('accept')
  const takesJson = !accept || /application\/json|application\/\*|\*\/\*/.test(accept)
  if (!takesJson || (accept?.includes('application/json') && accept.includes('text/event-stream'))) return request
  const headers = new Headers(request.headers)
  headers.set('accept', BOTH_ACCEPT_TYPES)
  return new Request(request, { headers })
}

async function serveLegacyAsJson(request: Request, authInfo: AuthInfo | undefined, onerror: (error: Error) => void): Promise<Response> {
  const { principal } = authInfo?.extra as unknown as AgentDoorRequest
  const body: unknown = await request.clone().json().catch(() => null)
  const server = buildMcpServer(principal, 'legacy', undefined, undefined, callsRetiredTool(body), request.signal)
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
  transport.onerror = onerror
  await server.connect(transport)
  try {
    return await transport.handleRequest(acceptingJson(request), authInfo ? { authInfo } : undefined)
  } finally {
    await transport.close().catch(() => undefined)
    await server.close().catch(() => undefined)
  }
}

export function createAgentDoorHandler(
  onerror: (error: Error) => void = (error) => console.error('[mcp]', error.message),
  bus: ServerEventBus = new DoorEventBus(),
) {
  const modern = createMcpHandler(
    (context) => {
      const { principal, clientCapabilities, traceparent, retiredCall } = context.authInfo?.extra as unknown as AgentDoorRequest
      return buildMcpServer(principal, 'modern', clientCapabilities, traceparent, retiredCall)
    },
    { legacy: 'reject', responseMode: 'auto', onerror, bus },
  )
  return {
    bus: modern.bus,
    async fetch(request: Request, options: { authInfo?: AuthInfo } = {}): Promise<Response> {
      if (request.method.toUpperCase() !== 'POST') return modern.fetch(request, options)
      if (await isLegacyRequest(request)) return serveLegacyAsJson(request, options.authInfo, onerror)
      if (request.headers.get('mcp-method') === 'subscriptions/listen' && options.authInfo) {
        const body: unknown = await request.clone().json().catch(() => null)
        const { authInfo } = options
        const door = authInfo.extra as unknown as AgentDoorRequest
        return withinOpenStreams(door.principal.session, request.signal, async () => {
          const opened = await serveListen((r, o) => modern.fetch(r, o), request, authInfo)
          return asksForTasks(body) ? serveTaskListen(body, door, request.signal, onerror, opened) : opened
        })
      }
      if (!options.authInfo) return modern.fetch(request, options)
      const extra = { ...options.authInfo.extra, ...(await requestMetaOf(request)) }
      return modern.fetch(request, { ...options, authInfo: { ...options.authInfo, extra } })
    },
  }
}

interface ListenBody {
  id?: string | number
  params?: { notifications?: { resourceSubscriptions?: unknown } }
}

async function serveListen(handle: (request: Request, options: { authInfo?: AuthInfo }) => Promise<Response>, request: Request, authInfo: AuthInfo): Promise<Response> {
  const { principal } = authInfo.extra as unknown as AgentDoorRequest
  let body: ListenBody | null = null
  try {
    body = (await request.clone().json()) as ListenBody
  } catch {
    body = null
  }
  const asked = body?.params?.notifications?.resourceSubscriptions
  let forwarded = request
  if (body && Array.isArray(asked)) {
    let allowed: string[]
    try {
      allowed = await readableUris({ principal }, asked.filter((uri): uri is string => typeof uri === 'string'))
    } catch (error) {
      if (!(error instanceof ProtocolError)) throw error
      return jsonRpcError(body.id ?? null, error.code, error.message)
    }
    const headers = new Headers(request.headers)
    headers.delete('content-length')
    const narrowed = { ...body, params: { ...body.params, notifications: { ...body.params?.notifications, resourceSubscriptions: allowed } } }
    forwarded = new Request(request.url, { method: 'POST', headers, body: JSON.stringify(narrowed), signal: request.signal })
  }
  return listeningAs(principal.session, () => handle(forwarded, { authInfo }))
}
