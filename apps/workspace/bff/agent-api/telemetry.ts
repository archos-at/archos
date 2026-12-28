import type { FileAllowance } from './run-files'
import 'server-only'

import { captureServer } from '@/lib/analytics/posthog-server'
import { type DoorCallTrace, reasonOf, recordToolCallTrace } from '@/lib/langfuse/tool-call-trace'
import { type CallDoor, callDoorOf, sessionSourceOf } from './call-origin'
import { variantOfRoute } from './catalog/merged-routes'
import type { Confirmation } from './confirmation'
import type { OperationClass } from './operation-class'
import type { CallDecision } from './policy'
import type { AgentPrincipal } from './principal'
import type { ProposalBudget } from './proposal-budget'
import type { Why } from './refusal-reason'

export interface McpCallContext {
  principal: AgentPrincipal
  signal?: AbortSignal
  door?: CallDoor
  confirmation?: Confirmation | null
  decisionSource?: DecisionSource
  confirmedKey?: string
  appHost?: 'declared' | 'undeclared' | 'unknown'
  protocol?: McpProtocol
  via?: CallVia
  askPath?: AskPath
  codeRun?: true
  /** The caller puts a file answer on disk, so it is streamed rather than sent in the result, within what the run may still read. */
  takesFiles?: FileAllowance
  /** The one class of operation the tool or script this call came through may run. */
  only?: OperationClass
  answersRunsAsTasks?: boolean
  proposals?: ProposalBudget
}

export interface McpProtocol {
  era: 'modern' | 'legacy'
  tasks: boolean
  traceparent?: string
}

export type CallVia = 'tool' | 'tasks/get' | 'tasks/cancel' | 'tasks/update' | 'subscriptions/listen'

export type AskPath = 'task' | 'progress' | 'wait'

function protocolProperties(ctx: McpCallContext): Record<string, string | boolean | null> {
  if (!ctx.protocol) return {}
  return {
    protocol_era: ctx.protocol.era,
    client_tasks: ctx.protocol.tasks,
    client_apps: ctx.appHost === 'declared',
    via: ctx.via ?? 'tool',
    trace_linked: ctx.protocol.traceparent !== undefined,
    ...(ctx.askPath ? { ask_path: ctx.askPath } : {}),
  }
}

export type DecisionSource = 'elicitation' | 'app' | 'app-unverified' | 'handed_over'

export type RecordedDecision = CallDecision | 'refused' | 'confirm' | 'declined' | 'person_required'

export function recordOperationCalled(
  ctx: McpCallContext,
  call: {
    operation: string | null
    domain: string | null
    decision: RecordedDecision
    status: number
    startedAt: number
    trace?: DoorCallTrace
    input?: Record<string, unknown>
    output?: Record<string, unknown>
    problemCode?: string
    looks?: Readonly<Record<string, string | number>>
    notShown?: string
    /** Given when `operation` is a door name, which may also be the route of its default variant; `null` for none. */
    variant?: string | null
    why?: Why
  },
): void {
  const { principal } = ctx
  const endedAt = Date.now()
  const of = call.operation === null || call.variant !== undefined ? undefined : variantOfRoute(call.operation)
  const operation = of?.operation ?? call.operation
  const variant = of?.variant ?? call.variant ?? null
  const why = call.status < 400 ? {} : (call.why ?? {})
  void recordToolCallTrace({
    operation,
    variant,
    ...(call.problemCode ? { problemCode: call.problemCode } : {}),
    ...(call.looks ? { looks: call.looks } : {}),
    ...(call.notShown ? { notShown: call.notShown } : {}),
    ...why,
    domain: call.domain,
    door: callDoorOf(ctx),
    decision: call.decision,
    ...(ctx.decisionSource ? { decisionSource: ctx.decisionSource } : {}),
    status: call.status,
    startedAt: call.startedAt,
    endedAt,
    clientId: principal.clientId,
    organizationId: principal.session.organizationId,
    userId: principal.session.userId,
    conversationId: principal.conversationId ?? null,
    protocol: protocolProperties(ctx),
    ...(ctx.protocol?.traceparent ? { traceparent: ctx.protocol.traceparent } : {}),
    ...(call.trace ? { trace: call.trace } : {}),
    ...(call.input ? { input: call.input } : {}),
    ...(call.output ? { output: call.output } : {}),
  })
  captureServer({
    event: 'agent_operation_called',
    distinctId: principal.session.userId,
    organizationId: principal.session.organizationId,
    properties: {
      operation,
      variant,
      domain: call.domain,
      door: callDoorOf(ctx),
      session_source: sessionSourceOf(ctx),
      decision: call.decision,
      ...(ctx.decisionSource ? { decision_source: ctx.decisionSource } : {}),
      status: call.status,
      ...(call.status < 400 ? {} : { reason: reasonOf({ ...call, ...why }), ...(why.fields?.length ? { fields: why.fields.join(',') } : {}) }),
      duration_ms: endedAt - call.startedAt,
      client_id: principal.clientId,
      ...protocolProperties(ctx),
    },
  })
}

export function recordOperationMissing(ctx: McpCallContext, description: string, category: string): void {
  const { principal } = ctx
  captureServer({
    event: 'agent_operation_missing',
    distinctId: principal.session.userId,
    organizationId: principal.session.organizationId,
    properties: {
      description_length: description.length,
      category,
      door: callDoorOf(ctx),
      session_source: sessionSourceOf(ctx),
      client_id: principal.clientId,
    },
  })
}
