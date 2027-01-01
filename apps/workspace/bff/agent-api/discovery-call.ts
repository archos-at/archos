import 'server-only'

import { withConversationOrigin } from './operation-origin'
import { ownShelfReadable, reachOf } from './own-shelf'
import type { CallToolResult } from '@modelcontextprotocol/server'
import { ApiError } from '@/lib/api/errors'
import { type BackendOperation, callBackendOperation } from './backend-operations'
import { actingDoorOf } from './call-origin'
import { needsPersonDetailsSchema } from '@/lib/connectors/wire'
import { kindOf } from '@/lib/conversation-context/types'
import { NOT_AGENT_OWN } from '@/lib/documents/lifecycle-types'
import { doorCallTrace, traceparentOf } from '@/lib/langfuse/tool-call-trace'
import {
  type OperationInput,
  OperationInputError,
  type OperationResult,
  callOperation,
  checkedInput,
  isBinaryBody,
  isRedirectBody,
  validateOperationInput,
} from './dispatch'
import { NOTHING_CHANGED, TRY_AGAIN, withFirstWords } from './first-words'
import { inputRefusal, notRun, routingRefusal, sendLine, takesSecrets } from './input-refusal'
import { CLASS_TOOLS, type OperationClass, classOf } from './operation-class'
import { type Why, whyAnswered, whyFaults } from './refusal-reason'
import { SCRIPT_READ, SCRIPT_RUN } from './script-run-offer'
import { versionConflict } from './version-conflict'
import { changedOnFailure, nextStepAfter } from './after-refusal'
import { correctedCall, shownTo, unknownOperation } from './unknown-operation'
import { READ_REFUSALS } from './conversation-audience'
import { backendInputRefusal, backendReadAsMeant } from './backend-input'
import { ranLine, readAsMeant } from './first-guess'
import { READ_GATE_DETAIL, problemFailure, problemOf, refusalResult } from './door-problem'
import { featureDisabledProblem } from '@/lib/authz/feature-disabled'
import type { KnownFeatureFlag } from '@/lib/authz/feature-flags'
import { EVIDENCE_KEY, MAX_EVIDENCE_CHARS } from './evidence-record'
import { fromBackendResult, fromOperationResult, recordsIn, said, withRecords } from './discovery-results'
import { asksForMounts, asksServer, askServer, fromServerAnswer, looksOnServer, stagedForLook, withImpliedHow, withServerMounts } from './server-files'
import { askedBeside, withServerBeside } from './server-beside'
import { faultsOf } from './input-faults'
import { isRecord } from './json-record'
import { type AgentOperation, type DoorOperation, PERSONAL_SHELF, annotationsOf, isMerged, withInputDefaults } from './operation'
import { doorNameOf, findMergedOperation, findOperation } from './catalog'
import { oncePerKey } from './door-idempotency'
import { proposeOperation } from './operation-proposals'
import { ANSWER_PAGE, oneLine } from './print'
import { valuesBefore } from './read-before'
import { type ProposalBudget, RUN_PROPOSALS_SPENT, returnProposal, takeProposal } from './proposal-budget'
import { SHELF_WORD, shelfWordOfSearch } from './shelf-word'
import type { CallRefusal } from './variants'
import type { ActingTurn } from './acting-session'
import {
  callDecision,
  canSee,
  backendInputOf,
  findVisibleBackendOperation,
  findCallableOperation,
  findVisibleOperation,
  licensedTextFor,
  visibleRoute,
} from './policy'
import { type TakenLook, lookBudgetMetadata, notShownOf, settleLook, takeLook } from './look-budget'
import type { AgentPrincipal } from './principal'
import { backendReadShape, readGateFor, sharedConversationReadRefusal } from './read-gate'
import { type ObservedCall, observedLawLookup } from './law-lookup-trace'
import { startedRunTask } from './run-task-start'
import { type McpCallContext, recordOperationCalled } from './telemetry'
import { directWriteRefusal } from './write-gate'

function turnOf(principal: AgentPrincipal): ActingTurn | undefined {
  if (principal.credential !== 'turn' || !principal.conversationId) return undefined
  return {
    conversationId: principal.conversationId,
    answerMessageId: principal.answerMessageId ?? null,
    focus: principal.decision?.focus ?? null,
    kind: principal.decision?.kind ?? null,
  }
}

export async function runBackendOperation(
  ctx: McpCallContext,
  op: BackendOperation,
  given: Record<string, unknown>,
  page?: number,
): Promise<CallToolResult> {
  const startedAt = Date.now()
  const held = heldToItsClass(ctx, { name: op.name }, op.annotations, given)
  if (held) {
    recordOperationCalled(ctx, { operation: op.name, domain: op.domain, decision: 'refused', status: 400, startedAt, problemCode: WRONG_TOOL })
    return held
  }
  const { sent, repaired } = ctx.codeRun ? { sent: given, repaired: false } : backendReadAsMeant(ctx.principal, op, given)
  const misfit = backendInputRefusal(ctx.principal, op, sent)
  if (misfit) {
    recordOperationCalled(ctx, { operation: op.name, domain: op.domain, decision: 'refused', status: 400, startedAt, problemCode: 'VALIDATION_ERROR', why: whyFaults(misfit.faults) })
    return problemFailure(misfit.text, 400, 'VALIDATION_ERROR')
  }
  const shelved = op.shelfWord ? shelfWordOfSearch(op.name, sent) : { args: sent }
  if ('refusal' in shelved) {
    recordOperationCalled(ctx, { operation: op.name, domain: op.domain, decision: 'refused', status: 400, startedAt, problemCode: 'VALIDATION_ERROR', why: { reason: 'wrong_shelf', fields: ['shelf'] } })
    return problemFailure(shelved.refusal, 400, 'VALIDATION_ERROR')
  }
  const input = shelved.args
  const trace = doorCallTrace()
  const record = (status: number, observed?: ObservedCall, said: DoorSaid = {}) =>
    recordOperationCalled(ctx, { operation: op.name, domain: op.domain, decision: 'run', status, startedAt, trace, ...observed, ...said })
  const observes = op.name === 'law-lookup'
  const projectId = typeof input.projectId === 'string' ? input.projectId : undefined
  let look: TakenLook | undefined
  let shown: unknown
  try {
    const refused = await readGateFor(ctx.principal).beforeRead(backendReadShape(op), { body: { projectId } })
    if (refused) {
      record(403, observes ? observedLawLookup(input, null) : undefined, { problemCode: 'FORBIDDEN' })
      return problemFailure(refused, 403, 'FORBIDDEN', READ_GATE_DETAIL)
    }
    const { door, sessionSource } = actingDoorOf(ctx)
    const { principal } = ctx
    const turn = principal.credential === 'turn' && principal.signedTurn ? { signed: principal.signedTurn, projectId: principal.projectId ?? null } : undefined
    const ownShelf = !turn && ownShelfReadable(ctx) && (projectId === undefined || input[SHELF_WORD] === PERSONAL_SHELF)
    if (op.countsLooks) look = await takeLook(principal, Date.now())
    const ofServer = { op, principal, named: projectId, signal: ctx.signal }
    const asked = { call: { name: op.name, input: given }, page }
    if (op.name === 'files-browse' && asksServer(input)) {
      const answered = await askServer(ofServer, input)
      record(answered.status, undefined, saidOf(op, answered))
      const answer = answered.ok && isRecord(answered.body) ? fromServerAnswer(answered.body, asked, ctx.codeRun === true) : refusalResult(answered)
      return repaired ? saying(answer, ranLine(op.name, sent, false)) : answer
    }
    const looked = op.name === 'document-look' && looksOnServer(input) ? await stagedForLook(ofServer, input) : { input }
    const answered = 'refused' in looked ? looked.refused : await callBackendOperation(op.name, looked.input, principal.session, {
      projectId,
      kind: kindOf(door, sessionSource),
      traceparent: traceparentOf(trace),
      ...(turn ? { turn } : {}),
      ...(look ? { looks: look.before } : {}),
      ...(ownShelf ? { ownShelf: true as const } : {}),
      ...(licensedTextFor(principal, op.name) ? { licensedText: true as const } : {}),
    })
    const result = op.name === 'files-browse' && asksForMounts(input) ? await withServerMounts(ofServer, answered) : answered
    if (result.ok) shown = result.body
    const refusedInput = result.status === 422 ? backendInputRefusal(ctx.principal, op, sent, true) : null
    record(result.status, observes ? observedLawLookup(input, result) : undefined, { ...saidOf(op, result), ...(refusedInput ? { why: whyFaults(refusedInput.faults) } : {}) })
    if (refusedInput) return problemFailure(refusedInput.text, 422, problemOf(422, result.body).code)
    const answer = fromBackendResult(op, result, { codeRun: ctx.codeRun === true, signedTurn: turn !== undefined }, asked)
    return repaired ? saying(answer, ranLine(op.name, sent, false)) : answer
  } catch (error) {
    console.error('[mcp] backend operation failed', op.name, error)
    record(500, undefined, { problemCode: 'INTERNAL_ERROR' })
    return problemFailure(`${op.name} did not answer. ${NOTHING_CHANGED} ${TRY_AGAIN}`, 500, 'INTERNAL_ERROR')
  } finally {
    if (look) await settleLook(look, shown)
  }
}

interface DoorSaid {
  problemCode?: string
  looks?: Record<string, string | number>
  notShown?: string
  why?: Why
}

function saidOf(op: BackendOperation, result: OperationResult): DoorSaid {
  if (!result.ok) return { problemCode: problemOf(result.status, result.body).code, why: whyAnswered(result.body) }
  if (!op.countsLooks) return {}
  const looks = lookBudgetMetadata(result.body)
  const notShown = notShownOf(result.body)
  return { ...(looks ? { looks } : {}), ...(notShown ? { notShown } : {}) }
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

export interface ReadRefusal {
  refusal: string
  status: number
}

export async function readOperationBody(
  ctx: McpCallContext,
  name: string,
  given: OperationInput & Readonly<Record<string, unknown>>,
): Promise<{ body: unknown } | ReadRefusal> {
  const found = findVisibleOperation(ctx.principal, name)
  const notARead = { refusal: `${name} is not a read this connection may run.`, status: 404 }
  if (!found) return notARead
  const routed = visibleRoute(ctx.principal, found, given)
  if ('refusal' in routed) return { refusal: routingRefusal(found, { ...given }, routed, shownTo(ctx.principal, found)), status: 400 }
  const { op, input } = routed
  if (!annotationsOf(op).readOnlyHint || callDecision(ctx.principal, op) !== 'run') return notARead
  const outcome = await executeOperation(ctx, op, input)
  if ('refusal' in outcome) return { refusal: textOf(outcome.refusal), status: outcome.status }
  const { ok, status, body } = outcome.result
  return ok ? { body } : { refusal: withFirstWords(status, problemOf(status, body).detail), status }
}

const textOf = (result: CallToolResult): string => result.content.map((block) => (block.type === 'text' ? block.text : '')).join('')

function whyRouted(op: DoorOperation, { about, unknownValue }: CallRefusal): Why {
  if (about === 'twice') return { reason: 'field_twice' }
  if (about === 'shelf') return { reason: 'wrong_shelf', fields: ['shelf'] }
  const fields = isMerged(op) ? [op.discriminator] : []
  return { reason: unknownValue ? 'unknown_variant' : 'missing_field', fields }
}

export async function runOperation(ctx: McpCallContext, name: string, given: OperationInput, page?: number): Promise<CallToolResult> {
  const startedAt = Date.now()
  const found = findCallableOperation(ctx.principal, name)
  if (!found) {
    const backend = findVisibleBackendOperation(ctx.principal, name)
    if (backend) return runBackendOperation(ctx, backend, withImpliedHow(backendInputOf(isRecord(given) ? { ...given } : {})), page)
    const refusal = unknownOperation(ctx, name, { ...given })
    recordOperationCalled(ctx, { operation: null, domain: null, decision: 'refused', status: refusalStatusOf(refusal), startedAt, ...problemCodeOf(refusal) })
    return refusal
  }
  const asWritten = { ...given }
  const meant = ctx.codeRun ? asWritten : readAsMeant(found, asWritten, shownTo(ctx.principal, found))
  const routed = visibleRoute(ctx.principal, found, meant)
  if ('refusal' in routed) {
    const status = routed.feature ? 403 : routed.code === 'UNKNOWN_OPERATION' ? 404 : 400
    const refusal = routed.feature
      ? featureValueResult(routed.refusal, routed.feature)
      : problemFailure(routingRefusal(found, { ...given }, routed, shownTo(ctx.principal, found)), status, routed.code)
    recordOperationCalled(ctx, { operation: found.name, domain: found.domain, decision: 'refused', status, startedAt, variant: null, ...problemCodeOf(refusal), why: routed.feature ? {} : whyRouted(found, routed) })
    return refusal
  }
  const { op } = routed
  const input = ctx.confirmedKey && routed.input.idempotencyKey === undefined ? { ...routed.input, idempotencyKey: ctx.confirmedKey } : routed.input
  if (op.tier === 'code' && !ctx.codeRun) {
    recordOperationCalled(ctx, { operation: found.name, domain: found.domain, decision: 'refused', status: 400, startedAt, problemCode: CODE_MODE_ONLY, variant: routed.variant ?? null })
    return problemFailure(codeModeRefusal(found.name, routed.variant), 400, CODE_MODE_ONLY)
  }
  const held = heldToItsClass(ctx, { name: found.name, variant: routed.variant, discriminator: isMerged(found) ? found.discriminator : undefined }, annotationsOf(op), given)
  if (held) {
    recordOperationCalled(ctx, { operation: op.name, domain: op.domain, decision: 'refused', status: 400, startedAt, problemCode: WRONG_TOOL })
    return held
  }
  const answer = await runRoute(ctx, op, input, { calledAs: found.name, page, startedAt })
  return meant === asWritten ? answer : saying(answer, ranLine(found.name, meant, takesSecrets(found)))
}

function saying(result: CallToolResult, line: string): CallToolResult {
  const [first, ...rest] = result.content
  if (first?.type !== 'text') return { ...result, content: [{ type: 'text', text: line }, ...result.content] }
  return { ...result, content: [{ ...first, text: `${line}\n${first.text}` }, ...rest] }
}

export const WRONG_TOOL = 'WRONG_TOOL'
const NEEDS_YES = 'NEEDS_YES'

const CLASS_DOES: Readonly<Record<OperationClass, string>> = { read: 'only reads', change: 'changes something', delete: 'deletes, or changes who may do what' }

interface Called {
  readonly name: string
  readonly variant?: string
  readonly discriminator?: string
}

/** A call held to one class (`ctx.only`: the tool or script it came through) runs nothing of another. */
function heldToItsClass(ctx: McpCallContext, { name, variant, discriminator }: Called, annotations: Parameters<typeof classOf>[0], given: object): CallToolResult | null {
  const { only } = ctx
  const needed = classOf(annotations)
  if (!only || needed === only) return null
  const what = variant && discriminator ? `${name} with ${discriminator} ${variant}` : name
  if (ctx.codeRun) {
    const where = needed === 'delete' ? `${CLASS_TOOLS.delete} on its own` : SCRIPT_RUN
    return problemFailure(notRun(`${what} ${CLASS_DOES[needed]}, and ${SCRIPT_READ} only reads; call it with ${where}`), 400, WRONG_TOOL)
  }
  const reason = `${what} ${CLASS_DOES[needed]}: it runs with ${CLASS_TOOLS[needed]}, not ${CLASS_TOOLS[only]}`
  return problemFailure(notRun(reason, sendLine(name, { ...given })), 400, WRONG_TOOL)
}

/** The refusal a held call gets, or null when it may go on to run or be refused for another reason. */
export function wrongToolRefusal(ctx: McpCallContext, name: unknown, input: unknown): CallToolResult | null {
  if (!ctx.only || typeof name !== 'string' || !isRecord(input ?? {})) return null
  const found = findCallableOperation(ctx.principal, name)
  if (!found) {
    const backend = findVisibleBackendOperation(ctx.principal, name)
    return backend ? heldToItsClass(ctx, { name: backend.name }, backend.annotations, (input ?? {}) as object) : null
  }
  const routed = visibleRoute(ctx.principal, found, (input ?? {}) as OperationInput)
  if ('refusal' in routed || (routed.op.tier === 'code' && !ctx.codeRun)) return null
  const discriminator = isMerged(found) ? found.discriminator : undefined
  return heldToItsClass(ctx, { name: found.name, variant: routed.variant, discriminator }, annotationsOf(routed.op), (input ?? {}) as object)
}

interface RouteCall {
  readonly calledAs?: string
  readonly page?: number
  readonly startedAt?: number
}

export async function runRoute(
  ctx: McpCallContext,
  op: AgentOperation,
  input: OperationInput,
  { calledAs = op.name, page, startedAt = Date.now() }: RouteCall = {},
): Promise<CallToolResult> {
  const decision = callDecision(ctx.principal, op)
  const record = (status: number, problemCode?: string, why?: Why) =>
    recordOperationCalled(ctx, { operation: op.name, domain: op.domain, decision, status, startedAt, ...(problemCode ? { problemCode } : {}), ...(why ? { why } : {}) })

  if (decision === 'propose') return proposeCall(ctx, op, input, record, calledAs)
  if ((page ?? 1) > 1 && !annotationsOf(op).readOnlyHint && input.idempotencyKey === undefined) {
    record(400, 'VALIDATION_ERROR', { reason: 'paged_write', fields: [ANSWER_PAGE] })
    return problemFailure(PAGED_WRITE, 400, 'VALIDATION_ERROR')
  }
  const isWellFormed = faultsOf(op, checkedInput(op, input)).length === 0
  const asksFirst = isWellFormed ? await op.needsYes?.(ctx.principal.session, input) : null
  if (asksFirst) {
    record(409, NEEDS_YES)
    return problemFailure(notRun(asksFirst), 409, NEEDS_YES)
  }
  const before = isWellFormed ? await valuesBefore(ctx, op, input) : undefined
  const outcome = await executeOperation(ctx, op, input, startedAt)
  if ('refusal' in outcome) return outcome.refusal
  const waiting = waitsForPerson(ctx.principal, outcome.result)
  if (waiting) {
    return proposeCall(
      ctx,
      op,
      input,
      (status, problemCode, why) => recordOperationCalled(ctx, { operation: op.name, domain: op.domain, decision: 'propose', status, startedAt, ...(problemCode ? { problemCode } : {}), ...(why ? { why } : {}) }),
      calledAs,
      waiting.summary,
    )
  }
  if (!outcome.result.ok) {
    const conflict = await versionConflict(ctx, op, input, outcome.result, readOperationBody)
    return conflict ?? refusalResult(outcome.result, nextStepAfter(op, input, outcome.result.status))
  }
  const task = ctx.answersRunsAsTasks ? startedRunTask(op.name, input.params?.id, outcome.result.body) : null
  if (task) return task
  const printing = { page, before: outcome.result.replayed ? undefined : before, mayCall: (next: AgentOperation) => canSee(ctx.principal, next) }
  const answer = fromOperationResult(op, outcome.result, input, undefined, printing)
  return withPreparedWrite(ctx, op, input, outcome.result.body, answer)
}

async function withPreparedWrite(
  ctx: McpCallContext,
  op: AgentOperation,
  input: OperationInput,
  body: unknown,
  answer: CallToolResult,
): Promise<CallToolResult> {
  const next = op.preparesWrite?.(body, input)
  const write = next && findOperation(next.operation)
  if (!write || callDecision(ctx.principal, write) !== 'propose') return answer
  const startedAt = Date.now()
  const asked = await proposeCall(
    ctx,
    write,
    next.input,
    (status) => recordOperationCalled(ctx, { operation: write.name, domain: write.domain, decision: 'propose', status, startedAt }),
    doorNameOf(write.name),
    next.summary,
  )
  const read = answer.content.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n').slice(0, MAX_EVIDENCE_CHARS)
  const both = { ...answer, content: [...answer.content, ...asked.content], _meta: { ...asked._meta, ...answer._meta } }
  return withRecords(both, { ...recordsIn(answer), ...recordsIn(asked), [EVIDENCE_KEY]: read })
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

function waitsForPerson(principal: AgentPrincipal, result: OperationResult): { summary?: string } | null {
  if (principal.credential !== 'turn' || result.status !== 403 || !isRecord(result.body)) return null
  const { details } = result.body
  if (isRecord(details) && details.reason === NOT_AGENT_OWN) return {}
  const asked = needsPersonDetailsSchema.safeParse(details)
  return asked.success ? { summary: asked.data.summary } : null
}

async function filedWithinBudget(budget: ProposalBudget | undefined, file: () => ReturnType<typeof proposeOperation>): Promise<OperationResult> {
  if (!(await takeProposal(budget))) return { status: 429, ok: false, body: { error: RUN_PROPOSALS_SPENT, code: 'RUN_PROPOSALS_SPENT' } }
  try {
    return { status: 202, ok: true, body: await file() }
  } catch (error) {
    await returnProposal(budget)
    throw error
  }
}

async function proposeCall(
  ctx: McpCallContext,
  op: AgentOperation,
  input: OperationInput,
  record: RecordStatus,
  called: string,
  given?: string,
): Promise<CallToolResult> {
  const { principal } = ctx
  const budget = ctx.proposals ?? principal.runProposals
  try {
    const validated = validateOperationInput(op, input)
    const parsed = { ...validated, idempotencyKey: op.proposedOnceAs?.(validated) ?? validated.idempotencyKey }
    const file = () => filedWithinBudget(budget, () => proposeOperation({ principal, op, input: parsed, summary: given }))
    const filed = await oncePerKey(op, parsed, principal.session, false, file, `proposal:${principal.conversationId ?? ''}`)
    record(filed.status, filed.ok ? undefined : (filed.body as { code?: string }).code)
    if (!filed.ok) {
      const { error, code } = filed.body as { error: string; code: string }
      return problemFailure(error, filed.status, code)
    }
    const { proposalId, summary } = filed.body as Awaited<ReturnType<typeof proposeOperation>>
    const waits = filed.replayed && op.proposedOnceAs
      ? `Still waits for the person, and is shown to them again with this answer: ${oneLine(summary)} (proposal ${proposalId}). Nothing has changed yet.`
      : filed.replayed
      ? `Proposed before under this key: ${oneLine(summary)} (proposal ${proposalId}). It was not proposed again. The person may have decided it since: proposal-get tells.`
      : `Waits for the person: ${oneLine(summary)} (proposal ${proposalId}). Nothing has changed yet.`
    const answer = said(waits, { decision: 'propose', proposalId, summary, operation: called })
    return withRecords(answer, {
      proposal: {
        id: proposalId,
        operation: op.name,
        summary,
        input: { params: parsed.params, query: parsed.query, body: parsed.body },
        awaited: op.outsideAnswer !== undefined,
      },
    })
  } catch (error) {
    return operationFailure(op, error, record)
  }
}

export interface OperationRefusal {
  refusal: CallToolResult
  status: number
  code?: string
}

function failedHere(op: AgentOperation): string {
  return `${doorNameOf(op.name)} did not answer. ${changedOnFailure(op)}`
}

function inputNotAnObject(ctx: McpCallContext, name: string, input: unknown): string {
  const read = typeof input === 'string' ? parsedInput(input) : null
  return notRun(`${name} takes an object as input, not ${Array.isArray(input) ? 'a list' : `a ${typeof input}`}`, read && correctedCall(ctx, name, read))
}

function parsedInput(text: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(text)
    return isRecord(value) ? value : null
  } catch {
    return null
  }
}

export async function executeOperation(
  ctx: McpCallContext,
  op: AgentOperation,
  input: OperationInput,
  startedAt = Date.now(),
): Promise<{ result: OperationResult } | OperationRefusal> {
  const record = (status: number, problemCode?: string, why?: Why) =>
    recordOperationCalled(ctx, { operation: op.name, domain: op.domain, decision: 'run', status, startedAt, ...(problemCode ? { problemCode } : {}), ...(why ? { why } : {}) })
  try {
    const gate = readGateFor(ctx.principal)
    const agentWrite = ctx.principal.credential === 'turn' && !annotationsOf(op).readOnlyHint
    const refused = agentWrite ? await directWriteRefusal(ctx.principal, op, input) : await gate.beforeRead(op, input)
    if (refused === READ_REFUSALS.unknown) validateOperationInput(op, input)
    if (refused) {
      record(403, 'FORBIDDEN')
      return { refusal: problemFailure(refused, 403, 'FORBIDDEN', READ_GATE_DETAIL), status: 403, code: 'FORBIDDEN' }
    }
    const turn = turnOf(ctx.principal)
    const asked = ctx.takesFiles ? withInputDefaults(input, op.scriptDefaults) : input
    const result = await callOperation(op, withConversationOrigin(op, asked, ctx.principal.conversationId), ctx.principal.session, 'agent', {
      decisionSource: ctx.decisionSource,
      clientId: ctx.principal.clientId ?? undefined,
      ...reachOf(ctx),
      ...(turn ? { turn } : {}),
      ...(ctx.takesFiles ? { takesFiles: ctx.takesFiles } : {}),
    })
    const late = annotationsOf(op).readOnlyHint ? await gate.afterRead(op, input) : null
    if (late) record(403, 'FORBIDDEN')
    else if (result.ok) record(result.status)
    else record(result.status, problemOf(result.status, result.body).code, whyAnswered(result.body))
    if (late) {
      discardFile(result.body)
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

type RecordStatus = (status: number, problemCode?: string, why?: Why) => void

function discardFile(body: unknown): void {
  if (isBinaryBody(body)) void body.stream?.cancel().catch(() => undefined)
}

function operationFailure(op: AgentOperation, error: unknown, record: RecordStatus): CallToolResult {
  return failureOf(op, error, record).refusal
}

function failureOf(op: AgentOperation, error: unknown, record: RecordStatus): OperationRefusal {
  if (error instanceof OperationInputError) {
    record(400, 'VALIDATION_ERROR', error.refused ? whyFaults(error.refused.faults) : { reason: 'wrong_value' })
    return { refusal: problemFailure(inputRefusal(op, error), 400, 'VALIDATION_ERROR'), status: 400, code: 'VALIDATION_ERROR' }
  }
  if (error instanceof ApiError) {
    record(error.status, error.code)
    return { refusal: problemFailure(error.message, error.status, error.code), status: error.status, code: error.code }
  }
  console.error('[mcp] operation failed', op.name, error)
  record(500, 'INTERNAL_ERROR')
  return { refusal: problemFailure(failedHere(op), 500, 'INTERNAL_ERROR'), status: 500 }
}

function rawCallOf(args: unknown): { name: string; input: unknown } | null {
  if (!isRecord(args) || typeof args.name !== 'string' || args.name === '') return null
  return { name: args.name, input: args.input ?? {} }
}

export function catalogCallOf(principal: AgentPrincipal, args: unknown): { operation: string; input: OperationInput } | null {
  const asked = pageAsked(args)
  const call = 'refusal' in asked ? null : rawCallOf(asked.call)
  if (!call || !isRecord(call.input) || !findCallableOperation(principal, call.name)) return null
  return { operation: call.name, input: call.input as OperationInput }
}

function pageAsked(args: unknown): { page?: number; call: unknown } | { refusal: string } {
  if (!isRecord(args) || !isRecord(args.input) || !(ANSWER_PAGE in args.input)) return { call: args }
  const { [ANSWER_PAGE]: page, ...input } = args.input
  if (typeof page !== 'number' || !Number.isInteger(page) || page < 1) return { refusal: `${ANSWER_PAGE} is the number of a page, from 1.` }
  return { page, call: { ...args, input } }
}

function badCall(ctx: McpCallContext, text: string, why: Why, operation: string | null = null): Promise<CallToolResult> {
  const found = operation === null ? undefined : findCallableOperation(ctx.principal, operation)
  recordOperationCalled(ctx, { operation: found?.name ?? null, domain: found?.domain ?? null, decision: 'refused', status: 400, startedAt: Date.now(), variant: null, problemCode: 'VALIDATION_ERROR', why })
  return Promise.resolve(problemFailure(text, 400, 'VALIDATION_ERROR'))
}

async function runBesideServer(ctx: McpCallContext, name: string, input: Record<string, unknown>, page?: number): Promise<CallToolResult> {
  if ((page ?? 1) > 1) return runOperation(ctx, name, input as OperationInput, page)
  const answer = await runOperation(ctx, name, input as OperationInput, page)
  return answer.isError ? answer : withServerBeside(answer, askedBeside(ctx, name, input), ctx)
}

export function callOperationTool(ctx: McpCallContext, args: unknown): Promise<CallToolResult> {
  const asked = pageAsked(args)
  if ('refusal' in asked) return badCall(ctx, asked.refusal, { reason: 'bad_page', fields: [ANSWER_PAGE] })
  const call = rawCallOf(asked.call)
  if (!call) return badCall(ctx, 'A call needs { name, input }, with an operation name from search-operations.', { reason: 'bad_call', fields: ['name'] })
  if (isRecord(call.input)) return runBesideServer(ctx, call.name, call.input, asked.page)
  return badCall(ctx, inputNotAnObject(ctx, call.name, call.input), { reason: 'input_not_object', fields: ['input'] }, call.name)
}
