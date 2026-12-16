import 'server-only'

import type { LangfuseClient } from '@langfuse/client'
import { type Counter, metrics } from '@opentelemetry/api'
import type { LangfuseApiConfig } from './config'

export const OTLP_TRACES_PATH = '/api/public/otel/v1/traces'
const SCOPE = 'workspace.bff.langfuse'
const SEND_TIMEOUT_MS = 5_000
const MOST_SAID = 500

export type SpanAttribute = string | number | boolean | readonly string[] | null | undefined

export interface LangfuseSpan {
  traceId: string
  spanId: string
  parentSpanId?: string
  name: string
  startedAt: number
  endedAt: number
  attributes: Record<string, SpanAttribute>
  failed?: string
}

type OtlpValue = { stringValue: string } | { intValue: number } | { doubleValue: number } | { boolValue: boolean } | { arrayValue: { values: OtlpValue[] } }

function otlpValue(value: Exclude<SpanAttribute, null | undefined>): OtlpValue {
  if (typeof value === 'string') return { stringValue: value }
  if (typeof value === 'boolean') return { boolValue: value }
  if (typeof value === 'number') return Number.isInteger(value) ? { intValue: value } : { doubleValue: value }
  return { arrayValue: { values: value.map((item) => ({ stringValue: item })) } }
}

const nanos = (ms: number): string => (BigInt(Math.trunc(ms)) * BigInt(1_000_000)).toString()

export function otlpTraceRequest(spans: readonly LangfuseSpan[], serviceName = process.env.OTEL_SERVICE_NAME?.trim() || 'workspace') {
  return {
    resourceSpans: [
      {
        resource: { attributes: [{ key: 'service.name', value: { stringValue: serviceName } }] },
        scopeSpans: [
          {
            scope: { name: SCOPE },
            spans: spans.map((span) => ({
              traceId: span.traceId,
              spanId: span.spanId,
              ...(span.parentSpanId ? { parentSpanId: span.parentSpanId } : {}),
              name: span.name,
              kind: 1,
              startTimeUnixNano: nanos(span.startedAt),
              endTimeUnixNano: nanos(Math.max(span.endedAt, span.startedAt)),
              attributes: Object.entries(span.attributes).flatMap(([key, value]) =>
                value === null || value === undefined ? [] : [{ key, value: otlpValue(value) }],
              ),
              status: span.failed ? { code: 2, message: span.failed } : {},
            })),
          },
        ],
      },
    ],
  }
}

const randomHex = (bytes: number): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (byte) => byte.toString(16).padStart(2, '0')).join('')

export const randomTraceId = (): string => randomHex(16)
export const randomSpanId = (): string => randomHex(8)

let rejected: Counter | null = null

function countRejected(kind: 'spans' | 'events', what: string, count: number): void {
  rejected ??= metrics.getMeter('langfuse').createCounter('langfuse.export.rejected', {
    description: 'Spans or ingestion events the BFF sent that Langfuse refused or never took',
  })
  rejected.add(count, { kind, what })
}

const said = (text: string): string => text.replace(/\s+/g, ' ').trim().slice(0, MOST_SAID)

const basicAuth = (config: LangfuseApiConfig): string =>
  `Basic ${Buffer.from(`${config.publicKey}:${config.secretKey}`).toString('base64')}`

async function readText(response: Response): Promise<string> {
  try {
    return await response.text()
  } catch {
    return ''
  }
}

function partialRejection(body: string): { spans: number; message: string } | null {
  try {
    const parsed = JSON.parse(body) as { partialSuccess?: { rejectedSpans?: number | string; errorMessage?: string } }
    const spans = Number(parsed.partialSuccess?.rejectedSpans ?? 0)
    return spans > 0 ? { spans, message: parsed.partialSuccess?.errorMessage ?? '' } : null
  } catch {
    return null
  }
}

export async function sendSpans(config: LangfuseApiConfig, what: string, spans: readonly LangfuseSpan[]): Promise<boolean> {
  if (spans.length === 0) return true
  let response: Response
  try {
    response = await fetch(`${config.baseUrl}${OTLP_TRACES_PATH}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-langfuse-ingestion-version': '4', authorization: basicAuth(config) },
      body: JSON.stringify(otlpTraceRequest(spans)),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    })
  } catch (error) {
    countRejected('spans', what, spans.length)
    console.warn(`[Langfuse] ${what}: ${spans.length} span(s) not sent:`, error instanceof Error ? error.message : error)
    return false
  }
  const body = await readText(response)
  if (!response.ok) {
    countRejected('spans', what, spans.length)
    console.warn(`[Langfuse] ${what}: ${OTLP_TRACES_PATH} answered ${response.status}, ${spans.length} span(s) refused: ${said(body)}`)
    return false
  }
  const partial = partialRejection(body)
  if (partial) {
    countRejected('spans', what, partial.spans)
    console.warn(`[Langfuse] ${what}: ${partial.spans} of ${spans.length} span(s) refused: ${said(partial.message)}`)
    return false
  }
  return true
}

type IngestionBatch = Parameters<LangfuseClient['api']['ingestion']['batch']>[0]

export async function sendIngestion(client: LangfuseClient, what: string, batch: IngestionBatch): Promise<boolean> {
  if (batch.batch.length === 0) return true
  let errors: { id: string; status: number; message?: string; error?: unknown }[]
  try {
    const answer = await client.api.ingestion.batch(batch, { timeoutInSeconds: SEND_TIMEOUT_MS / 1000, maxRetries: 1 })
    errors = answer?.errors ?? []
  } catch (error) {
    countRejected('events', what, batch.batch.length)
    console.warn(`[Langfuse] ${what}: ${batch.batch.length} ingestion event(s) not sent:`, error instanceof Error ? error.message : error)
    return false
  }
  if (errors.length === 0) return true
  countRejected('events', what, errors.length)
  const first = errors[0]!
  const message = first.message ?? (typeof first.error === 'string' ? first.error : JSON.stringify(first.error ?? ''))
  console.warn(`[Langfuse] ${what}: ${errors.length} of ${batch.batch.length} ingestion event(s) refused, first ${first.status}: ${said(message)}`)
  return false
}
