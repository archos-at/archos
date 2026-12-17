import 'server-only'

import { withConversationOrigin } from './operation-origin'
import { ownShelfReadable } from './own-shelf'
import type { CallToolResult } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { ApiError } from '@/lib/api/errors'
import { type BackendOperation, callBackendOperation } from './backend-operations'
import { actingDoorOf } from './call-origin'
import { kindOf } from '@/lib/conversation-context/types'
import { NOT_AGENT_OWN } from '@/lib/documents/lifecycle-types'
import { doorCallTrace, traceparentOf } from '@/lib/langfuse/tool-call-trace'
import {
  type OperationInput,
  OperationInputError,
  type OperationResult,
  callOperation,
  isRedirectBody,
  validateOperationInput,
} from './dispatch'
import { READ_GATE_DETAIL, problemFailure, problemOf, refusalResult } from './door-problem'
import { featureDisabledProblem } from '@/lib/authz/feature-disabled'
import type { KnownFeatureFlag } from '@/lib/authz/feature-flags'
import { IF_MATCH_MAX_LENGTH, inputSchemaOf, variantSchemaOf } from './discovery-input-schema'
import { failure, fromBackendResult, fromOperationResult, said, withRecords } from './discovery-results'
import { isRecord } from './json-record'
import { MAX_SEARCH_QUERY_LENGTH, rank } from './discovery-search'
import { type AgentOperation, annotationsOf } from './operation'
import { doorNameOf, findMergedOperation, variantOfRoute } from './catalog'
import { proposeOperation } from './operation-proposals'
import { ANSWER_PAGE, oneLine } from './print'
import { valuesBefore } from './read-before'
import { RUN_PROPOSALS_SPENT, takeProposal } from './proposal-budget'
import { shelfWordOfSearch } from './shelf-word'
import { whereInputIs } from './variants'
import type { ActingTurn } from './acting-session'
import {
  callDecision,
  canSee,
  backendInputOf,
  findVisibleBackendOperation,
  findCallableOperation,
  findVisibleOperation,
  retiredNameRefusal,
  licensedTextFor,
  visibleRoute,
  withheldFeature,
} from './policy'
import { keepLooksSpent, lookBudgetMetadata, notShownOf, looksSpent } from './look-budget'
import type { AgentPrincipal } from './principal'
import { backendReadShape, readGateFor, sharedConversationReadRefusal } from './read-gate'
import { type ObservedCall, observedLawLookup } from './law-lookup-trace'
import { type McpCallContext, recordOperationCalled } from './telemetry'
import { directWriteRefusal } from './write-gate'

function turnOf(principal: AgentPrincipal): ActingTurn | undefined {
  if (principal.credential !== 'turn' || !principal.conversationId) return undefined
  return {
    conversationId: principal.conversationId,
    answerMessageId: principal.answerMessageId ?? null,
    focus: principal.decision?.focus ?? null,
  }
}

export async function runBackendOperation(
  ctx: McpCallContext,
  op: BackendOperation,
  given: Record<string, unknown>,
  page?: number,
): Promise<CallToolResult> {
  const startedAt = Date.now()
  const shelved = op.shelfWord ? shelfWordOfSearch(op.name, given) : { args: given }
  if ('refusal' in shelved) {
    recordOperationCalled(ctx, { operation: op.name, domain: op.domain, decision: 'refused', status: 400, startedAt })
    return problemFailure(shelved.refusal, 400, 'VALIDATION_ERROR')
  }
  const input = shelved.args
  const trace = doorCallTrace()
  const record = (status: number, observed?: ObservedCall, said: DoorSaid = {}) =>
    recordOperationCalled(ctx, { operation: op.name, domain: op.domain, decision: 'run', status, startedAt, trace, ...observed, ...said })
  const observes = op.name === 'law-lookup'
  const projectId = typeof input.projectId === 'string' ? input.projectId : undefined
  try {
    const refused = await readGateFor(ctx.principal).beforeRead(backendReadShape(op), { body: { projectId } })
    if (refused) {
      record(403, observes ? observedLawLookup(input, null) : undefined, { problemCode: 'FORBIDDEN' })
      return failure(refused)
    }
    const { door, sessionSource } = actingDoorOf(ctx)
    const { principal } = ctx
    const turn = principal.credential === 'turn' && principal.signedTurn ? { signed: principal.signedTurn, projectId: principal.projectId ?? null } : undefined
    const looksAt = Date.now()
    const result = await callBackendOperation(op.name, input, principal.session, {
      projectId,
      kind: kindOf(door, sessionSource),
      traceparent: traceparentOf(trace),
      ...(turn ? { turn } : {}),
      ...(op.countsLooks ? { looks: await looksSpent(principal, looksAt) } : {}),
      ...(licensedTextFor(principal, op.name) ? { licensedText: true as const } : {}),
    })
    if (op.countsLooks && result.ok) await keepLooksSpent(principal, looksAt, result.body)
    record(result.status, observes ? observedLawLookup(input, result) : undefined, saidOf(op, result))
    return fromBackendResult(op, result, { codeRun: ctx.codeRun === true, signedTurn: turn !== undefined }, { call: { name: op.name, input: given }, page })
  } catch (error) {
    console.error('[mcp] backend operation failed', op.name, error)
    record(500, undefined, { problemCode: 'INTERNAL_ERROR' })
    return problemFailure(`${op.name} failed on the server. Try again; if it persists, report it.`, 500, 'INTERNAL_ERROR')
  }
}

interface DoorSaid {
  problemCode?: string
  looks?: Record<string, string | number>
  notShown?: string
}

function saidOf(op: BackendOperation, result: OperationResult): DoorSaid {
  if (!result.ok) return { problemCode: problemOf(result.status, result.body).code }
  if (!op.countsLooks) return {}
  const looks = lookBudgetMetadata(result.body)
  const notShown = notShownOf(result.body)
  return { ...(looks ? { looks } : {}), ...(notShown ? { notShown } : {}) }
}

export function unknownOperation(ctx: McpCallContext, name: string): CallToolResult {
  const retired = retiredNameRefusal(ctx.principal, name)
  if (retired) return problemFailure(retired, 404, 'UNKNOWN_OPERATION')
  const feature = withheldFeature(ctx.principal, name)
  if (feature) return refusalResult({ status: 403, ok: false, body: featureDisabledProblem(feature) })
  const near = rank(ctx, name.slice(0, MAX_SEARCH_QUERY_LENGTH), undefined)
    .slice(0, 5)
    .map((hit) => hit.name)
  const hint = near.length > 0 ? ` Closest: ${near.join(', ')}.` : ''
  return problemFailure(`Unknown operation "${name}".${hint} Use search-operations to find the right name.`, 404, 'UNKNOWN_OPERATION')
}

export function featureValueResult(refusal: string, feature: KnownFeatureFlag): CallToolResult {
  return refusalResult({ status: 403, ok: false, body: { ...featureDisabledProblem(feature), detail: refusal, error: refusal } })
}

export function problemCodeOf(result: CallToolResult): { problemCode?: string } {
  const problem = isRecord(result.structuredContent) ? result.structuredContent.problem : undefined
  return isRecord(problem) && typeof problem.code === 'string' ? { problemCode: problem.code } : {}
}

export function refusalStatusOf(result: CallToolResult): number {
  const problem = isRecord(result.structuredContent) ? result.structuredContent.problem : undefined
  return isRecord(problem) && typeof problem.status === 'number' ? problem.status : 404
}

export async function readOperationBody(
  ctx: McpCallContext,
  name: string,
  given: OperationInput & Readonly<Record<string, unknown>>,
): Promise<{ body: unknown } | { refusal: string }> {
  const found = findVisibleOperation(ctx.principal, name)
  const routed = found ? visibleRoute(ctx.principal, found, given) : undefined
  if (routed && 'refusal' in routed) return { refusal: routed.refusal }
  const op = routed?.op
  const input = routed?.input ?? {}
  if (!op || !annotationsOf(op).readOnlyHint || callDecision(ctx.principal, op) !== 'run') {
    return { refusal: `${name} is not a read this connection may run.` }
  }
  const startedAt = Date.now()
  const record = (status: number) =>
    recordOperationCalled(ctx, { operation: op.name, domain: op.domain, decision: 'run', status, startedAt })
  try {
    const refused = await readGateFor(ctx.principal).beforeRead(op, input)
    if (refused) {
      record(403)
      return { refusal: refused }
    }
    const turn = turnOf(ctx.principal)
    const result = await callOperation(op, withConversationOrigin(op, input, ctx.principal.conversationId), ctx.principal.session, 'agent', {
      ownShelfReadable: ownShelfReadable(ctx),
      ...(turn ? { turn } : {}),
    })
    record(result.status)
    if (!result.ok) return { refusal: `${name} was refused (HTTP ${result.status}).` }
    const late = await readGateFor(ctx.principal).afterRead(op, input)
    if (late) {
      record(403)
      return { refusal: late }
    }
    return { body: result.body }
  } catch (error) {
    if (error instanceof OperationInputError) {
      record(400)
      return { refusal: inputRefusal(op, error) }
    }
    if (error instanceof ApiError) {
      record(error.status)
      return { refusal: `${error.message} (HTTP ${error.status}, ${error.code})` }
    }
    console.error('[mcp] operation read failed', op.name, error)
    record(500)
    return { refusal: `${name} failed on the server.` }
  }
}

export async function runOperation(ctx: McpCallContext, name: string, given: OperationInput, page?: number): Promise<CallToolResult> {
  const startedAt = Date.now()
  const found = findCallableOperation(ctx.principal, name)
  if (!found) {
    const backend = findVisibleBackendOperation(ctx.principal, name)
    if (backend) return runBackendOperation(ctx, backend, backendInputOf(name, isRecord(given) ? { ...given } : {}), page)
    const refusal = unknownOperation(ctx, name)
    recordOperationCalled(ctx, { operation: null, domain: null, decision: 'refused', status: refusalStatusOf(refusal), startedAt, ...problemCodeOf(refusal) })
    return refusal
  }
  const routed = visibleRoute(ctx.principal, found, given)
  if ('refusal' in routed) {
    const status = routed.feature ? 403 : routed.code === 'UNKNOWN_OPERATION' ? 404 : 400
    const refusal = routed.feature ? featureValueResult(routed.refusal, routed.feature) : problemFailure(routed.refusal, status, routed.code)
    recordOperationCalled(ctx, { operation: found.name, domain: found.domain, decision: 'refused', status, startedAt, ...problemCodeOf(refusal) })
    return refusal
  }
  const { op, input } = routed
  if (op.tier === 'code' && !ctx.codeRun) {
    recordOperationCalled(ctx, { operation: found.name, domain: found.domain, decision: 'refused', status: 400, startedAt, problemCode: CODE_MODE_ONLY })
    return problemFailure(codeModeRefusal(found.name, routed.variant), 400, CODE_MODE_ONLY)
  }
  const decision = callDecision(ctx.principal, op)
  const record = (status: number) =>
    recordOperationCalled(ctx, { operation: op.name, domain: op.domain, decision, status, startedAt })

  if (decision === 'propose') return proposeCall(ctx, op, input, record, found.name)
  if ((page ?? 1) > 1 && !annotationsOf(op).readOnlyHint && input.idempotencyKey === undefined) {
    record(400)
    return problemFailure(PAGED_WRITE, 400, 'VALIDATION_ERROR')
  }
  const before = await valuesBefore(ctx, op, input)
  const outcome = await executeOperation(ctx, op, input, startedAt)
  if ('refusal' in outcome) return outcome.refusal
  if (isOthersWorkRefusal(ctx.principal, outcome.result)) {
    return proposeCall(
      ctx,
      op,
      input,
      (status) => recordOperationCalled(ctx, { operation: op.name, domain: op.domain, decision: 'propose', status, startedAt }),
      found.name,
    )
  }
  return fromOperationResult(op, outcome.result, input, undefined, { page, before, mayCall: (next) => canSee(ctx.principal, next) })
}

const PAGED_WRITE = `${ANSWER_PAGE} pages an answer that was read. This call changes something, so it was not run again. Send the idempotencyKey of the first call to see its answer.`

export const CODE_MODE_ONLY = 'CODE_MODE_ONLY'

export const CODE_RUN_META_KEY = 'workspace/code-run'

export function codeModeRefusal(name: string, variant: string | undefined): string {
  const merged = findMergedOperation(name)
  const what = merged && variant ? `${name} with ${merged.discriminator} ${variant}` : name
  return `${what} runs only from code mode: name ${name} in a script-run script's operations and call it there. describe-operation shows its input.`
}

export function codeRunOf(ctx: McpCallContext, meta: Readonly<Record<string, unknown>> | undefined): McpCallContext {
  return meta?.[CODE_RUN_META_KEY] === true ? { ...ctx, codeRun: true } : ctx
}

function isOthersWorkRefusal(principal: AgentPrincipal, result: OperationResult): boolean {
  if (principal.credential !== 'turn' || result.status !== 403 || !isRecord(result.body)) return false
  const details = result.body.details
  return isRecord(details) && details.reason === NOT_AGENT_OWN
}

async function proposeCall(
  ctx: McpCallContext,
  op: AgentOperation,
  input: OperationInput,
  record: (status: number) => void,
  called: string,
): Promise<CallToolResult> {
  if (!takeProposal(ctx.proposals ?? ctx.principal.runProposals)) {
    record(429)
    return problemFailure(RUN_PROPOSALS_SPENT, 429, 'RUN_PROPOSALS_SPENT')
  }
  try {
    const parsed = validateOperationInput(op, input)
    const proposal = await proposeOperation({ principal: ctx.principal, op, input: parsed })
    record(202)
    const { proposalId, summary } = proposal
    const waits = `Waits for the person: ${oneLine(summary)} (proposal ${proposalId}). Nothing has changed yet.`
    const answer = said(waits, { decision: 'propose', proposalId, summary, operation: called })
    return withRecords(answer, { proposal: { id: proposalId, operation: called, summary } })
  } catch (error) {
    return operationFailure(op, error, record)
  }
}

export interface OperationRefusal {
  refusal: CallToolResult
  status: number
  code?: string
}

export async function executeOperation(
  ctx: McpCallContext,
  op: AgentOperation,
  input: OperationInput,
  startedAt = Date.now(),
): Promise<{ result: OperationResult } | OperationRefusal> {
  const record = (status: number, problemCode?: string) =>
    recordOperationCalled(ctx, { operation: op.name, domain: op.domain, decision: 'run', status, startedAt, ...(problemCode ? { problemCode } : {}) })
  try {
    const gate = readGateFor(ctx.principal)
    const agentWrite = ctx.principal.credential === 'turn' && !annotationsOf(op).readOnlyHint
    const refused = agentWrite ? await directWriteRefusal(ctx.principal, op, input) : await gate.beforeRead(op, input)
    if (refused) {
      record(403, 'FORBIDDEN')
      return { refusal: problemFailure(refused, 403, 'FORBIDDEN', READ_GATE_DETAIL), status: 403, code: 'FORBIDDEN' }
    }
    const turn = turnOf(ctx.principal)
    const result = await callOperation(op, withConversationOrigin(op, input, ctx.principal.conversationId), ctx.principal.session, 'agent', {
      decisionSource: ctx.decisionSource,
      clientId: ctx.principal.clientId ?? undefined,
      ...actingDoorOf(ctx),
      ownShelfReadable: ownShelfReadable(ctx),
      ...(turn ? { turn } : {}),
    })
    record(result.status, result.ok ? undefined : problemOf(result.status, result.body).code)
    const late = annotationsOf(op).readOnlyHint ? await gate.afterRead(op, input) : null
    if (late) {
      record(403, 'FORBIDDEN')
      return { refusal: problemFailure(late, 403, 'FORBIDDEN', READ_GATE_DETAIL), status: 403, code: 'FORBIDDEN' }
    }
    if (isRedirectBody(result.body) && !(await gate.mayHandOnLink())) {
      return { refusal: problemFailure(sharedConversationReadRefusal(), 403, 'FORBIDDEN', READ_GATE_DETAIL), status: 403, code: 'FORBIDDEN' }
    }
    return { result }
  } catch (error) {
    return failureOf(op, error, record)
  }
}

type RecordStatus = (status: number, problemCode?: string) => void

function operationFailure(op: AgentOperation, error: unknown, record: RecordStatus): CallToolResult {
  return failureOf(op, error, record).refusal
}

function failureOf(op: AgentOperation, error: unknown, record: RecordStatus): OperationRefusal {
  if (error instanceof OperationInputError) {
    record(400, 'VALIDATION_ERROR')
    return { refusal: problemFailure(inputRefusal(op, error), 400, 'VALIDATION_ERROR'), status: 400, code: 'VALIDATION_ERROR' }
  }
  if (error instanceof ApiError) {
    record(error.status, error.code)
    return { refusal: problemFailure(`${error.message} (HTTP ${error.status}, ${error.code})`, error.status, error.code), status: error.status, code: error.code }
  }
  console.error('[mcp] operation failed', op.name, error)
  record(500, 'INTERNAL_ERROR')
  return { refusal: problemFailure(`${doorNameOf(op.name)} failed on the server. Try again; if it persists, report it.`, 500, 'INTERNAL_ERROR'), status: 500 }
}

const INLINE_SCHEMA_CHARS = 2_000

function inputRefusal(op: AgentOperation, error: OperationInputError): string {
  const of = variantOfRoute(op.name)
  const merged = of && findMergedOperation(of.operation)
  if (!of || !merged) {
    return schemaHint(error.message, op.name, inputSchemaOf(op), `Use describe-operation for ${op.name} to see its input schema.`)
  }
  const message = error.message.replace(`${op.name}:`, `${merged.name} (${merged.discriminator} ${of.variant}):`)
  return schemaHint(message, `${merged.name} with variant ${of.variant}`, variantSchemaOf(merged, of.variant), whereInputIs(merged, of.variant))
}

function schemaHint(message: string, of: string, schema: unknown, where: string): string {
  const text = JSON.stringify(schema)
  return text.length <= INLINE_SCHEMA_CHARS ? `${message}. The input schema of ${of}: ${text}` : `${message}. ${where}`
}

const callInput = z.object({
  name: z.string().min(1),
  input: z
    .looseObject({
      params: z.record(z.string(), z.string()).optional(),
      query: z.record(z.string(), z.unknown()).optional(),
      body: z.unknown().optional(),
      ifMatch: z.string().min(1).max(IF_MATCH_MAX_LENGTH).optional(),
      idempotencyKey: z.string().min(1).max(255).optional(),
    })
    .optional(),
})

const backendCallInput = z.object({ name: z.string().min(1), input: z.record(z.string(), z.unknown()).optional() })

export function catalogCallOf(principal: AgentPrincipal, args: unknown): { operation: string; input: OperationInput } | null {
  const parsed = callInput.safeParse(args)
  if (!parsed.success || !findCallableOperation(principal, parsed.data.name)) return null
  return { operation: parsed.data.name, input: parsed.data.input ?? {} }
}

function pageAsked(args: unknown): { page?: number; call: unknown } | { refusal: string } {
  if (!isRecord(args) || !isRecord(args.input) || !(ANSWER_PAGE in args.input)) return { call: args }
  const { [ANSWER_PAGE]: page, ...input } = args.input
  if (typeof page !== 'number' || !Number.isInteger(page) || page < 1) return { refusal: `${ANSWER_PAGE} is the number of a page, from 1.` }
  return { page, call: { ...args, input } }
}

export function callOperationTool(ctx: McpCallContext, args: unknown): Promise<CallToolResult> {
  const asked = pageAsked(args)
  if ('refusal' in asked) return Promise.resolve(problemFailure(asked.refusal, 400, 'VALIDATION_ERROR'))
  const { page, call } = asked
  const backendName = isRecord(call) && typeof call.name === 'string' ? call.name : null
  const backend = backendName ? findVisibleBackendOperation(ctx.principal, backendName) : undefined
  if (backend) {
    const flat = backendCallInput.safeParse(call)
    if (!flat.success) return Promise.resolve(failure(`call-operation needs { name, input } with ${backend.name}'s arguments.`))
    return runBackendOperation(ctx, backend, backendInputOf(backendName ?? backend.name, flat.data.input ?? {}), page)
  }
  if (backendName && !findCallableOperation(ctx.principal, backendName)) {
    return runOperation(ctx, backendName, {})
  }
  const parsed = callInput.safeParse(call)
  if (!parsed.success) {
    return Promise.resolve(failure('call-operation needs { name, input: { params?, query?, body? } }.'))
  }
  return runOperation(ctx, parsed.data.name, parsed.data.input ?? {}, page)
}
