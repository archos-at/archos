import 'server-only'

import { LangfuseClient } from '@langfuse/client'
import { configuredAppHost } from '@/lib/app-origin'
import { deploymentName } from '@/lib/boot'
import { type LangfuseApiConfig, langfuseApiConfig } from './config'
import { type LangfuseSpan, type SpanAttribute, randomSpanId, randomTraceId, sendSpans } from './export'

export const TOOL_CALL_TRACE_NAME = 'agent-tool-call'

export interface ToolCallRecord {
  operation: string | null
  variant?: string | null
  problemCode?: string
  looks?: Readonly<Record<string, string | number>>
  notShown?: string
  domain: string | null
  door: 'mcp' | 'piloti' | 'a2a' | 'platform'
  decision: 'run' | 'propose' | 'refused' | 'confirm' | 'declined' | 'person_required'
  decisionSource?: 'elicitation' | 'app' | 'app-unverified' | null
  status: number
  startedAt: number
  endedAt: number
  clientId: string | null
  organizationId: string
  userId: string
  conversationId?: string | null
  protocol?: Record<string, string | boolean | null>
  traceparent?: string
  trace?: DoorCallTrace
  input?: Record<string, unknown>
  output?: Record<string, unknown>
}

const TRACEPARENT = /^[0-9a-f]{2}-([0-9a-f]{32})-([0-9a-f]{16})-[0-9a-f]{2}$/

export function traceIdOf(traceparent: string | undefined): string | null {
  const match = traceparent ? TRACEPARENT.exec(traceparent.trim().toLowerCase()) : null
  if (!match || /^0+$/.test(match[1]!) || /^0+$/.test(match[2]!)) return null
  return match[1]!
}

export function environment(raw = process.env.APP_ENV ?? ''): string | undefined {
  const value = raw.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)
  return value && !value.startsWith('langfuse') ? value : undefined
}

export function release(raw = process.env.GIT_SHA ?? ''): string | undefined {
  const value = raw.trim()
  return value && value !== 'unknown' ? value : undefined
}

/** Staging and production both run APP_ENV=production; these tags are what tell their traces apart in PostHog. */
export function deploymentTags(host = configuredAppHost(), deployment = deploymentName()): string[] {
  return [...(host ? [`app_host:${host}`] : []), ...(deployment ? [`deployment:${deployment}`] : [])]
}

const identityOn = () => process.env.TRACE_IDENTITY_ATTRIBUTES?.trim().toLowerCase() === 'true'

export interface DoorCallTrace {
  traceId: string
  spanId: string
}

export function doorCallTrace(): DoorCallTrace {
  return { traceId: randomTraceId(), spanId: randomSpanId() }
}

export const traceparentOf = (trace: DoorCallTrace): string => `00-${trace.traceId}-${trace.spanId}-01`

type Metadata = Record<string, string | number | boolean | null | undefined>

export function traceAttributes(trace: {
  name: string
  tags: readonly string[]
  metadata: Metadata
  sessionId?: string | null
  userId?: string | null
}): Record<string, SpanAttribute> {
  const env = environment()
  const rel = release()
  return {
    'langfuse.trace.name': trace.name,
    'langfuse.trace.tags': [...trace.tags],
    ...(trace.sessionId ? { 'langfuse.session.id': trace.sessionId } : {}),
    ...(trace.userId ? { 'langfuse.user.id': trace.userId } : {}),
    ...(env ? { 'langfuse.environment': env } : {}),
    ...(rel ? { 'langfuse.release': rel } : {}),
    ...prefixed('langfuse.trace.metadata.', trace.metadata),
  }
}

export const prefixed = (prefix: string, metadata: Metadata): Record<string, SpanAttribute> =>
  Object.fromEntries(Object.entries(metadata).map(([key, value]) => [`${prefix}${key}`, value]))

const MAX_PAYLOAD_CHARS = 16_000

const payload = (value: Record<string, unknown>): string => JSON.stringify(value).slice(0, MAX_PAYLOAD_CHARS)

export const valueOf = (operation: string | null, variant?: string | null): string =>
  operation === null ? 'unknown' : variant ? `${operation}#${variant}` : operation

export function outcomeOf(call: Pick<ToolCallRecord, 'status' | 'problemCode' | 'notShown'>): Metadata {
  if (call.notShown) return { outcome: 'not_shown' }
  return call.status < 400 ? { outcome: 'answered' } : { outcome: 'refused', problem_code: call.problemCode ?? `HTTP_${call.status}` }
}

export function toolCallSpan(call: ToolCallRecord, trace: DoorCallTrace): LangfuseSpan {
  const metadata: Metadata = {
    operation: call.operation ?? 'unknown',
    ...(call.variant ? { variant: call.variant } : {}),
    value: valueOf(call.operation, call.variant),
    ...outcomeOf(call),
    ...call.looks,
    domain: call.domain,
    door: call.door,
    decision: call.decision,
    ...(call.decisionSource ? { decision_source: call.decisionSource } : {}),
    status: call.status,
    duration_ms: call.endedAt - call.startedAt,
    client_id: call.clientId,
    ...call.protocol,
    ...(traceIdOf(call.traceparent) ? { client_trace_id: traceIdOf(call.traceparent) } : {}),
  }
  const identity = identityOn()
  const level = call.status >= 500 ? 'ERROR' : call.status >= 400 || call.notShown ? 'WARNING' : 'DEFAULT'
  return {
    traceId: trace.traceId,
    spanId: trace.spanId,
    name: `${call.door === 'a2a' ? 'a2a' : 'mcp'}.${call.operation ?? 'unknown'}`,
    startedAt: call.startedAt,
    endedAt: call.endedAt,
    attributes: {
      ...traceAttributes({
        name: TOOL_CALL_TRACE_NAME,
        tags: [
          'feature:agent-mcp',
          `door:${call.door}`,
          `decision:${call.decision}`,
          ...(call.status >= 400 ? [`error:${call.status}`] : []),
          ...(identity ? [`org:${call.organizationId}`] : []),
          ...deploymentTags(),
        ],
        metadata,
        sessionId: call.conversationId,
        userId: identity ? call.userId : null,
      }),
      'langfuse.observation.type': 'tool',
      ...(call.input ? { 'langfuse.observation.input': payload(call.input) } : {}),
      ...(call.output ? { 'langfuse.observation.output': payload(call.output) } : {}),
      'langfuse.observation.level': level,
      ...(call.status >= 400 ? { 'langfuse.observation.status_message': `HTTP ${call.status}` } : {}),
      ...(call.notShown ? { 'langfuse.observation.status_message': call.notShown } : {}),
      ...prefixed('langfuse.observation.metadata.', metadata),
    },
    ...(call.status >= 500 ? { failed: `HTTP ${call.status}` } : {}),
  }
}

let cached: { key: string; client: LangfuseClient } | null = null

export function clientFor(config: LangfuseApiConfig): LangfuseClient {
  const key = `${config.baseUrl}\u0000${config.publicKey}\u0000${config.secretKey}`
  if (cached?.key !== key) {
    cached = {
      key,
      client: new LangfuseClient({ publicKey: config.publicKey, secretKey: config.secretKey, baseUrl: config.baseUrl }),
    }
  }
  return cached.client
}

export async function recordToolCallTrace(call: ToolCallRecord): Promise<void> {
  const config = langfuseApiConfig()
  if (!config) return
  try {
    await sendSpans(config, TOOL_CALL_TRACE_NAME, [toolCallSpan(call, call.trace ?? doorCallTrace())])
  } catch (error) {
    console.warn('[Langfuse] tool call trace failed (non-fatal):', error)
  }
}
