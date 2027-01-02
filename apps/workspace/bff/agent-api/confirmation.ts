import 'server-only'

import { createHmac, randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import {
  CLIENT_CAPABILITIES_META_KEY,
  type CallToolResult,
  type InputRequiredResult,
  type RequestStateCodec,
  type ServerContext,
  createRequestStateCodec,
  inputRequired,
  inputResponse,
} from '@modelcontextprotocol/server'
import { configuredAppOrigin } from '@/lib/app-origin'
import { recordAuditEventAfterCommit } from '@/lib/audit/after-commit'
import { withTenant } from '@/lib/db/tenant-context'
import { type SigningKey, type SigningKeys, signingKeysFor } from '@/lib/signing-keys'
import { getProposal } from '@/lib/proposals/service'
import type { ProposedChangeView } from '@/lib/proposals/types'
import { type OperationInput, OperationInputError, validateOperationInput } from './dispatch'
import { type AgentOperation, annotationsOf } from './operation'
import { describeTargets, targetsOf } from './operation-targets'
import { findProjectName } from './operation-targets-repository'
import { clip, summaryOfOperation } from './operation-proposals'
import { findOperation } from './catalog'
import { isHandedOver } from './handover'
import { callDecision, findVisibleOperation, visibleRoute } from './policy'
import { PERSON_DECISION_REQUIRED } from './person-decision'
import type { AgentPrincipal } from './principal'
import { type McpCallContext, recordOperationCalled } from './telemetry'
import { PRODUCT_NAME } from '@/lib/brand'
import { ApiError } from '@/lib/api/errors'
import { wrongToolRefusal } from './discovery-call'
import { problemFailure, problemOf } from './door-problem'
import { NOT_ALLOWED } from './first-words'
import { isRecord } from './json-record'

export const CONFIRM_INPUT = 'confirm'

export const CONFIRMATION_TTL_SECONDS = 300

export interface PendingCall {
  readonly operation: string
  readonly input: OperationInput
}

interface PersonsYes extends PendingCall {
  readonly key?: string
}

interface Judged {
  readonly op: AgentOperation
  readonly input: OperationInput
}

function routedCall(principal: AgentPrincipal, call: PendingCall): Judged | null {
  const found = findVisibleOperation(principal, call.operation)
  const routed = found && visibleRoute(principal, found, call.input)
  return routed && !('refusal' in routed) ? routed : null
}

export interface Confirmation {
  readonly codec: RequestStateCodec<PersonsYes>
}

const confirmSchema = () => ({
  type: 'object' as const,
  properties: {
    confirm: { type: 'boolean' as const, title: 'Confirm', description: 'Check to let the agent make this change as you.' },
  },
  required: [CONFIRM_INPUT],
})

const SIGNING_DOMAIN = 'grid:mcp-request-state:v1'

const requestStateKeys = (): SigningKeys | null =>
  signingKeysFor('agent-confirmation', (token) => createHmac('sha256', token).update(SIGNING_DOMAIN, 'utf8').digest())

/** The SDK's codec holds one key, so the key's id stands before the state it minted. */
function codecOf(keys: SigningKeys, bind: (ctx: ServerContext) => string): RequestStateCodec<PersonsYes> {
  const withKey = ({ secret }: SigningKey) =>
    createRequestStateCodec<PersonsYes>({ key: secret, ttlSeconds: CONFIRMATION_TTL_SECONDS, bind })
  return {
    async mint(payload, ctx) {
      const state = await withKey(keys.current).mint(payload, ctx)
      return keys.current.id === null ? state : `${keys.current.id}.${state}`
    },
    async verify(state, ctx) {
      const named = /^([0-9a-f]{16})\.(.*)$/.exec(state)
      const key = keys.find(named ? named[1] : null)
      if (!key) throw new Error('unknown key')
      return withKey(key).verify(named ? named[2] : state, ctx)
    },
  }
}

function bindingOf(principal: AgentPrincipal): string {
  return [principal.session.organizationId, principal.session.userId, principal.clientId ?? ''].join('\0')
}

export function confirmationFor(principal: AgentPrincipal, keys: SigningKeys | null = requestStateKeys()): Confirmation | null {
  if (principal.credential !== 'person' || !keys) return null
  return { codec: codecOf(keys, (ctx) => `${ctx.mcpReq.method}\0${bindingOf(principal)}`) }
}

export function declaresFormElicitation(req: ServerContext): boolean {
  const envelope = req.mcpReq.envelope as Record<string, unknown> | undefined
  const capabilities = envelope?.[CLIENT_CAPABILITIES_META_KEY]
  const elicitation = isRecord(capabilities) ? capabilities.elicitation : undefined
  if (!isRecord(elicitation)) return false
  return elicitation.form !== undefined || elicitation.url === undefined
}

function runnableCall(principal: AgentPrincipal, call: PendingCall): Judged | null {
  const routed = routedCall(principal, call)
  return routed && callDecision(principal, routed.op) === 'run' ? routed : null
}

function whatThePersonDecides(result: CallToolResult): string | null {
  const problem = isRecord(result.structuredContent) ? result.structuredContent.problem : undefined
  if (!result.isError || !isRecord(problem) || problem.code !== PERSON_DECISION_REQUIRED) return null
  return isRecord(problem.details) && typeof problem.details.decides === 'string' ? problem.details.decides : 'This change'
}

function operationToConfirm(principal: AgentPrincipal, call: PendingCall): Judged | null {
  const routed = runnableCall(principal, call)
  if (!routed) return null
  const { op, input } = routed
  if (op.requiresPersonConfirmation || op.personDecides || op.personDecidesWhen?.(input)) return routed
  const annotations = annotationsOf(op)
  return !annotations.readOnlyHint && annotations.destructiveHint ? routed : null
}

export function needsThePerson(principal: AgentPrincipal, call: PendingCall): boolean {
  return operationToConfirm(principal, call) !== null
}

export function personRequiredResult(op: string, url: string | null): CallToolResult {
  const where = url
    ? ` Give the person this link, where they decide it in ${PRODUCT_NAME} themselves: ${url}`
    : ` The person decides it in ${PRODUCT_NAME} themselves.`
  const said =
    `${NOT_ALLOWED} ${op} runs only on the person's own yes, and this client cannot ask them for it (MCP form elicitation), ` +
    `so nothing was changed.${where} Do not call it again unless they ask you to.`
  return {
    isError: true,
    content: [{ type: 'text', text: said }],
    structuredContent: {
      decision: 'person_required',
      operation: op,
      changed: false,
      url,
      problem: problemOf(403, { error: said, code: PERSON_DECISION_REQUIRED }),
    },
  }
}

function refusalWithoutThePerson(ctx: McpCallContext, call: PendingCall): CallToolResult | null {
  if (ctx.principal.credential !== 'person') return null
  const routed = routedCall(ctx.principal, call)
  const op = routed?.op
  if (!routed || !op || callDecision(ctx.principal, op) !== 'run') return null
  let input: OperationInput
  try {
    input = validateOperationInput(op, routed.input)
  } catch (error) {
    if (error instanceof OperationInputError) return null
    throw error
  }
  const confirmation = op.requiresPersonConfirmation
  if (!confirmation && !op.personDecides && !op.personDecidesWhen?.(input)) return null
  const origin = configuredAppOrigin()
  recordOperationCalled(ctx, { operation: op.name, domain: op.domain, decision: 'person_required', status: 403, startedAt: Date.now(), why: { reason: 'needs_person' } })
  return personRequiredResult(call.operation, origin && confirmation ? `${origin}${confirmation.decideAt(input)}` : null)
}

async function refusedBeforeAsking(ctx: McpCallContext, { op, input }: Judged): Promise<CallToolResult | null> {
  const { session } = ctx.principal
  const check = op.checkBeforeAsking
  if (!check) return null
  const startedAt = Date.now()
  try {
    await withTenant({ organizationId: session.organizationId, userId: session.userId }, () => check(session, input))
    return null
  } catch (error) {
    if (!(error instanceof ApiError)) throw error
    const { status, code, message } = error
    recordOperationCalled(ctx, { operation: op.name, domain: op.domain, decision: 'refused', status, startedAt, problemCode: code })
    return problemFailure(message, status, code)
  }
}

async function namedTargets(principal: AgentPrincipal, op: AgentOperation, input: OperationInput): Promise<string[]> {
  const { session } = principal
  try {
    const views = await withTenant({ organizationId: session.organizationId, userId: session.userId }, () =>
      describeTargets(session, op, input),
    )
    return views.flatMap((view) => (view.name ? [`${view.type.replace('_', ' ')} "${view.name}"`] : []))
  } catch {
    return []
  }
}

const oneLine = (text: string, max = 160): string => clip(text.replace(/\s+/g, ' ').trim(), max)

export function describeProposal(proposal: ProposedChangeView): string {
  switch (proposal.kind) {
    case 'operation': {
      const named = (proposal.targets ?? []).flatMap((target) =>
        target.name ? [`${target.type.replace('_', ' ')} "${oneLine(target.name, 80)}"`] : [],
      )
      const on = named.length > 0 ? `, on ${named.join(', ')}` : ''
      return `an action, "${oneLine(proposal.payload.summary)}" (${proposal.payload.operation})${on}`
    }
    case 'file_operation': {
      const files = proposal.payload.operations.map((item) => (item.document ? `"${oneLine(item.document, 80)}"` : 'a file'))
      const shown = files.length > 3 ? `${files.slice(0, 3).join(', ')} and ${files.length - 3} more` : files.join(', ')
      return `a file ${proposal.payload.operation} of ${files.length === 1 ? 'one file' : `${files.length} files`}: ${shown}`
    }
    case 'memory':
      return `a note for ${PRODUCT_NAME} to remember (${proposal.payload.kind}): "${oneLine(proposal.payload.content)}"`
    case 'project_profile':
      return `a change to the project context, "${oneLine(proposal.payload.title)}"`
    case 'office_shelf_norm': {
      const norms = proposal.payload.documents.map((document) => `"${oneLine(document.designation ?? document.name, 80)}"`)
      return `moving ${norms.length === 1 ? 'a norm' : `${norms.length} norms`} into the office shelf: ${norms.join(', ')}`
    }
  }
}

async function decidedProposal(principal: AgentPrincipal, input: OperationInput): Promise<{ proposal: ProposedChangeView; project: string | null } | null> {
  const id = input.params?.id
  if (typeof id !== 'string') return null
  const { session } = principal
  try {
    return await withTenant({ organizationId: session.organizationId, userId: session.userId }, async () => {
      const proposal = await getProposal(session, id)
      const project = proposal.projectId ? await findProjectName(session.organizationId, proposal.projectId) : null
      return { proposal, project }
    })
  } catch {
    return null
  }
}

async function decisionMessage(principal: AgentPrincipal, op: AgentOperation, input: OperationInput): Promise<string | null> {
  const read = await decidedProposal(principal, input)
  if (!read) return null
  const verb = op.name === 'proposal-dismiss' ? 'discard' : 'apply'
  const proposed = read.proposal.kind === 'operation' ? read.proposal.payload : null
  const stated = proposed && findOperation(proposed.operation)?.askedInWords
  if (proposed && stated && verb === 'apply') return askedInWords(principal, stated, proposed.input)
  const where = read.project ? ` In project "${oneLine(read.project, 80)}".` : ''
  const effect = verb === 'discard' ? ' Discarding changes nothing in the workspace.' : ''
  return (
    `An agent connected to ${PRODUCT_NAME} wants to ${verb} this ${PRODUCT_NAME} proposal as you: ${describeProposal(read.proposal)}.` +
    `${where}${effect} Nothing happens unless you confirm.`
  )
}

async function askedInWords({ session }: AgentPrincipal, words: NonNullable<AgentOperation['askedInWords']>, input: OperationInput): Promise<string | null> {
  return withTenant({ organizationId: session.organizationId, userId: session.userId }, async () => {
    const what = await words(session, input)
    if (what === null) return null
    const project = typeof input.params?.id === 'string' ? await findProjectName(session.organizationId, input.params.id) : null
    const where = project ? ` in project "${oneLine(project, 80)}"` : ''
    return `An agent connected to ${PRODUCT_NAME} wants to put this into the decisions${where} as you:\n${what}\nNothing changes unless you confirm.`
  })
}

export async function confirmationMessage(principal: AgentPrincipal, op: AgentOperation, input: OperationInput): Promise<string> {
  const words = op.askedInWords && (await askedInWords(principal, op.askedInWords, input))
  if (words) return words
  const decision = op.personDecides ? await decisionMessage(principal, op, input) : null
  if (decision) return decision
  const what = summaryOfOperation(op, input).replace(/\.$/, '')
  const targets = await namedTargets(principal, op, input)
  const on = targets.length > 0 ? ` This affects ${targets.join(', ')}.` : ''
  return `An agent connected to ${PRODUCT_NAME} wants to make this change as you: ${what}.${on} Nothing changes unless you confirm.`
}

export const PERSON_DECLINED = 'PERSON_DECLINED'

export function declinedResult(op: string): CallToolResult {
  const said = `${NOT_ALLOWED} the person did not confirm ${op}, so nothing was changed. Do not call it again unless they ask you to.`
  return {
    isError: true,
    content: [{ type: 'text', text: said }],
    structuredContent: {
      decision: 'declined',
      operation: op,
      changed: false,
      problem: problemOf(403, { error: said, code: PERSON_DECLINED }),
    },
  }
}

const MISMATCH =
  'The confirmation the person gave was for a different call, so nothing was changed. Call the operation again to ask them.'

function auditDecision(
  principal: AgentPrincipal,
  op: AgentOperation,
  input: OperationInput,
  decision: 'applied' | 'failed' | 'declined',
  decisionSource: 'elicitation' | 'handed_over' = 'elicitation',
): void {
  let targets: { type: string; id: string }[] = []
  try {
    targets = targetsOf(op, input).filter((target) => target.type === 'project' || target.type === 'document')
  } catch {
    // Too many to name: the line still records the decision.
  }
  recordAuditEventAfterCommit({
    action: 'agent.operation.decided',
    organizationId: principal.session.organizationId,
    actor: { userId: principal.session.userId, email: principal.session.email || null },
    targetType: 'organization',
    targetId: principal.session.organizationId,
    alsoTargets: targets,
    metadata: { operation: op.name, decision, decisionSource, clientId: principal.clientId ?? '' },
  })
}

async function handedOverCall(principal: AgentPrincipal, call: PendingCall): Promise<Judged | null> {
  if (principal.credential !== 'person') return null
  const judged = runnableCall(principal, call)
  const act = judged?.op.handedOverAs
  if (!judged || !act || judged.op.handsOverOnlyWhen?.(judged.input) === false) return null
  try {
    validateOperationInput(judged.op, judged.input)
  } catch (error) {
    if (error instanceof OperationInputError) return null
    throw error
  }
  return (await isHandedOver(principal.session, act)) ? judged : null
}

export async function confirmThenRun(
  ctx: McpCallContext,
  req: ServerContext,
  call: PendingCall | null,
  run: (ctx: McpCallContext) => Promise<CallToolResult>,
): Promise<CallToolResult | InputRequiredResult> {
  if (call && wrongToolRefusal(ctx, call.operation, call.input)) return run(ctx)
  const confirmation = ctx.confirmation
  const beingAsked = confirmation && isRecord(req.mcpReq.requestState<PersonsYes>())
  const handedOver = call && !beingAsked ? await handedOverCall(ctx.principal, call) : null
  if (handedOver) {
    const result = await run({ ...ctx, decisionSource: 'handed_over' })
    if (!whatThePersonDecides(result)) {
      auditDecision(ctx.principal, handedOver.op, handedOver.input, result.isError ? 'failed' : 'applied', 'handed_over')
      return result
    }
  }
  if (call && !(confirmation && declaresFormElicitation(req))) {
    const refused = refusalWithoutThePerson(ctx, call)
    if (refused) return refused
  }
  if (!confirmation) return run(ctx)
  const pending = req.mcpReq.requestState<PersonsYes>()
  if (isRecord(pending)) return answered(ctx, req, confirmation, call, pending as PersonsYes, run)
  if (!call || !declaresFormElicitation(req)) return run(ctx)
  const judged = operationToConfirm(ctx.principal, call)
  if (!judged) {
    const result = await run(ctx)
    const why = whatThePersonDecides(result)
    const asked = why ? runnableCall(ctx.principal, call) : null
    return why && asked ? ask(ctx, req, confirmation, asked, call, `${why} needs your yes. `) : result
  }
  try {
    validateOperationInput(judged.op, judged.input)
  } catch (error) {
    if (error instanceof OperationInputError) return run(ctx)
    throw error
  }
  const refused = await refusedBeforeAsking(ctx, judged)
  if (refused) return refused
  return ask(ctx, req, confirmation, judged, call)
}

async function ask(
  ctx: McpCallContext,
  req: ServerContext,
  confirmation: Confirmation,
  judged: Judged,
  call: PendingCall,
  why = '',
): Promise<InputRequiredResult> {
  const startedAt = Date.now()
  const { op, input } = judged
  const requestState = await confirmation.codec.mint({ operation: call.operation, input: call.input, key: `confirmed-${randomUUID()}` }, req)
  const message = why + (await confirmationMessage(ctx.principal, op, input))
  recordOperationCalled(ctx, { operation: op.name, domain: op.domain, decision: 'confirm', status: 202, startedAt })
  return inputRequired({
    inputRequests: { [CONFIRM_INPUT]: inputRequired.elicit({ message, requestedSchema: confirmSchema() }) },
    requestState,
  })
}

async function answered(
  ctx: McpCallContext,
  req: ServerContext,
  confirmation: Confirmation,
  call: PendingCall | null,
  pending: PersonsYes,
  run: (ctx: McpCallContext) => Promise<CallToolResult>,
): Promise<CallToolResult | InputRequiredResult> {
  if (!call || call.operation !== pending.operation || !isDeepStrictEqual(call.input ?? {}, pending.input ?? {})) {
    return problemFailure(MISMATCH, 409, 'CONFIRMATION_MISMATCH')
  }
  const judged = runnableCall(ctx.principal, call)
  if (!judged) return run(ctx)
  const { op, input } = judged
  const answer = inputResponse(req.mcpReq.inputResponses, CONFIRM_INPUT)
  if (answer.kind !== 'elicit') return ask(ctx, req, confirmation, judged, call)
  if (answer.action !== 'accept' || answer.content?.confirm !== true) {
    recordOperationCalled(ctx, { operation: op.name, domain: op.domain, decision: 'declined', status: 403, startedAt: Date.now(), why: { reason: 'declined' } })
    auditDecision(ctx.principal, op, input, 'declined')
    return declinedResult(call.operation)
  }
  const result = await run({ ...ctx, decisionSource: 'elicitation', ...(pending.key ? { confirmedKey: pending.key } : {}) })
  auditDecision(ctx.principal, op, input, result.isError ? 'failed' : 'applied')
  return result
}
