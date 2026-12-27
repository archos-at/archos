import 'server-only'
import { z } from 'zod'
import { ApiError, UnprocessableError } from '@/lib/api/errors'
import { callOperation, checkedInput, OperationInputError, type OperationResult, validateOperationInput } from '@/lib/agent-api/dispatch'
import { withoutUnknownFields } from '@/lib/agent-api/input-faults'
import { isRecord } from '@/lib/agent-api/json-record'
import { findOperation } from '@/lib/agent-api/catalog'
import { MAX_OUTSIDE_ANSWER_CHARS, annotationsOf, type AgentOperation, type ProposalEnd } from '@/lib/agent-api/operation'
import { isOnDoor } from '@/lib/agent-api/exposure'
import { clip, oneLine } from '@/lib/agent-api/print/cell'
import { isAgentAskOperation } from '@/lib/agent-asks/ask-wire'
import type { AuthorizedSession } from '@/lib/auth/types'
import { applierOrigin, type AppliedProposal } from './applier-origin'
import type { TaskChoices } from '@/lib/tasks/brief'
import type { OperationPayload, ProposedChangeResult } from './types'
import { PRODUCT_NAME } from '@/lib/brand'

export const AGENT_ASK_REFUSAL =
  PRODUCT_NAME + ' cannot ask ' + PRODUCT_NAME + ': an ask is how another agent consults ' + PRODUCT_NAME + ', and a turn may not start another.'

export const PROPOSAL_DECISION_OPERATIONS: ReadonlySet<string> = new Set([
  'proposal-apply',
  'proposal-dismiss',
  'agent-change-undo',
])

export const PROPOSAL_DECISION_REFUSAL =
  PRODUCT_NAME + ' cannot apply, dismiss or undo a change for the person: they decide that themselves, on its own card.'

function unusableReason(op: AgentOperation | undefined, name: string): string | null {
  if (isAgentAskOperation(name)) return AGENT_ASK_REFUSAL
  if (!op || !isOnDoor(op.name)) return `The operation ${name} no longer exists`
  if (annotationsOf(op).readOnlyHint) return `The operation ${name} only reads, so there is nothing to apply`
  if (op.sensitivity) return `The operation ${name} is not one ${PRODUCT_NAME} may propose; make the change in ${PRODUCT_NAME} yourself`
  if (PROPOSAL_DECISION_OPERATIONS.has(op.name)) return PROPOSAL_DECISION_REFUSAL
  return null
}

function usableOperation(name: string): { op: AgentOperation } | { reason: string } {
  const op = findOperation(name)
  const reason = unusableReason(op, name)
  return reason || !op ? { reason: reason ?? `The operation ${name} no longer exists` } : { op }
}

export function requireProposableOperation(payload: OperationPayload): void {
  const found = usableOperation(payload.operation)
  if ('reason' in found) throw new UnprocessableError(found.reason, { reason: 'proposal-operation-unusable' })
  try {
    validateOperationInput(found.op, payload.input)
  } catch (error) {
    if (error instanceof OperationInputError) {
      throw new UnprocessableError(error.message, { reason: 'proposal-operation-input' })
    }
    throw error
  }
}

function routeMessage(status: number, body: unknown): string {
  if (typeof body === 'object' && body !== null && 'error' in body) {
    const message = (body as { error: unknown }).error
    if (typeof message === 'string' && message.trim()) return message
  }
  return `The operation failed (${status})`
}

/** The proposal stays open, so the person can accept it again. Never 409: that would say somebody decided it meanwhile. */
export class ProposalWaitsError extends ApiError {
  constructor(status: number, body: unknown) {
    const { code, details } = (typeof body === 'object' && body !== null ? body : {}) as { code?: unknown; details?: unknown }
    const reason = (details as { reason?: unknown } | null | undefined)?.reason
    const named = [reason, code].find((one): one is string => typeof one === 'string')
    super(status === 409 ? 503 : status, (named ?? 'PROPOSAL_WAITS').toUpperCase(), routeMessage(status, body), details)
  }
}

export const takesWithout = (payload: OperationPayload): boolean => findOperation(payload.operation)?.takesWithout === true
export const takesChoices = (payload: OperationPayload): boolean => findOperation(payload.operation)?.withChoices !== undefined
export const onlyAskerDecides = (payload: OperationPayload): boolean => findOperation(payload.operation)?.onlyAskerDecides === true

export async function dismissOperation(payload: OperationPayload, session: AuthorizedSession): Promise<void> {
  await findOperation(payload.operation)?.onDismissed?.(session, payload.input)
}

const endOf = (op: AgentOperation, result: OperationResult): ProposalEnd =>
  op.endsProposal?.(result) ?? (result.ok ? { as: 'done' } : { as: 'failed', reason: routeMessage(result.status, result.body) })

const routeError = z.object({ details: z.object({ reason: z.string().trim().min(1) }) })

function routeReasonCode(body: unknown): string | undefined {
  return routeError.safeParse(body).data?.details.reason
}

const failed = (label: string, reason: string, reasonCode?: string, answer?: string): ProposedChangeResult[] => [
  { label, ok: false, reason, ...(reasonCode ? { reasonCode } : {}), ...(answer ? { answer } : {}) },
]

const MAX_KEPT_FAILURE_CHARS = 4_000

function applied(label: string, op: AgentOperation, body: unknown): ProposedChangeResult[] {
  if (op.keepsAnswerOnProposal && isRecord(body)) return [{ label, ok: true, keptAnswer: body }]
  const outside = op.outsideAnswer?.(body)
  if (!outside) return [{ label, ok: true }]
  const said = outside.text.trim()
  if (outside.failed) {
    const reason = clip(`${oneLine(outside.from)} reports that it did not work: ${said}`, MAX_KEPT_FAILURE_CHARS)
    return failed(label, reason, 'connector-refused', clip(said, MAX_KEPT_FAILURE_CHARS))
  }
  const answer = clip(said, MAX_OUTSIDE_ANSWER_CHARS)
  const cut = outside.cut || answer !== said
  return [{ label, ok: true, from: oneLine(outside.from), tool: oneLine(outside.tool), ...(answer ? { answer } : {}), ...(cut ? { cut } : {}) }]
}

export async function applyOperation(
  payload: OperationPayload,
  context: AppliedProposal & { without?: readonly string[]; task?: TaskChoices }
): Promise<ProposedChangeResult[]> {
  const label = payload.summary
  const found = usableOperation(payload.operation)
  if ('reason' in found) return failed(label, found.reason)
  try {
    const { withChoices } = found.op
    const chosen =
      withChoices && context.task ? { ...payload.input, body: withChoices(payload.input.body, context.task) } : payload.input
    const proposed = withoutUnknownFields(found.op, checkedInput(found.op, chosen))
    const input = found.op.takesWithout ? { ...proposed, body: { without: context.without ?? [] } } : proposed
    const result = await callOperation(found.op, input, context.session, 'person', applierOrigin(context))
    const end = endOf(found.op, result)
    if (end.as === 'waiting') throw new ProposalWaitsError(result.status, result.body)
    return end.as === 'done' ? applied(label, found.op, result.body) : failed(label, end.reason, routeReasonCode(result.body))
  } catch (error) {
    if (error instanceof OperationInputError) return failed(label, error.message)
    throw error
  }
}
