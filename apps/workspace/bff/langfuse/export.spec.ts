/**
 * @vitest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LangfuseClient } from '@langfuse/client'
import { type LangfuseSpan, otlpTraceRequest, randomSpanId, randomTraceId, sendIngestion, sendSpans } from './export'

const config = { publicKey: 'pk', secretKey: 'sk', baseUrl: 'http://langfuse-web:3000' } // pragma: allowlist secret

const span: LangfuseSpan = {
  traceId: 'a'.repeat(32),
  spanId: 'b'.repeat(16),
  name: 'mcp.law-lookup',
  startedAt: Date.parse('2026-12-16T09:00:00.000Z'),
  endedAt: Date.parse('2026-12-16T09:00:00.250Z'),
  attributes: { text: 'x', whole: 3, part: 0.5, flag: false, tags: ['a', 'b'], none: null, unset: undefined },
}

const fetchMock = vi.fn<typeof fetch>()
const warned = () => vi.mocked(console.warn)

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock)
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('the OTLP request', () => {
  it('is OTLP/JSON as the OpenTelemetry exporter writes it: hex ids, nanosecond strings, typed attributes, no empty ones', () => {
    const [sent] = otlpTraceRequest([{ ...span, parentSpanId: 'c'.repeat(16), failed: 'HTTP 502' }], 'workspace').resourceSpans[0]!.scopeSpans[0]!.spans
    expect(sent).toEqual({
      traceId: span.traceId,
      spanId: span.spanId,
      parentSpanId: 'c'.repeat(16),
      name: 'mcp.law-lookup',
      kind: 1,
      startTimeUnixNano: '1797411600000000000',
      endTimeUnixNano: '1797411600250000000',
      attributes: [
        { key: 'text', value: { stringValue: 'x' } },
        { key: 'whole', value: { intValue: 3 } },
        { key: 'part', value: { doubleValue: 0.5 } },
        { key: 'flag', value: { boolValue: false } },
        { key: 'tags', value: { arrayValue: { values: [{ stringValue: 'a' }, { stringValue: 'b' }] } } },
      ],
      status: { code: 2, message: 'HTTP 502' },
    })
  })

  it('draws ids of the width W3C trace context needs', () => {
    expect(randomTraceId()).toMatch(/^[0-9a-f]{32}$/)
    expect(randomSpanId()).toMatch(/^[0-9a-f]{16}$/)
  })
})

describe('sendSpans', () => {
  it('posts to the OTLP endpoint with basic auth, as v4 ingestion, and answers true when Langfuse takes them', async () => {
    fetchMock.mockImplementation(async () => Response.json({}))
    await expect(sendSpans(config, 'agent-tool-call', [span])).resolves.toBe(true)
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('http://langfuse-web:3000/api/public/otel/v1/traces')
    expect(init.headers).toMatchObject({
      'content-type': 'application/json',
      'x-langfuse-ingestion-version': '4',
      authorization: `Basic ${Buffer.from('pk:sk').toString('base64')}`,
    })
    expect(console.warn).not.toHaveBeenCalled()
  })

  it('says the status and Langfuse’s words when it refuses the request', async () => {
    fetchMock.mockImplementation(async () => new Response('{"message":"Invalid public key"}', { status: 401 }))
    await expect(sendSpans(config, 'agent-tool-call', [span])).resolves.toBe(false)
    expect(String(warned().mock.calls[0]?.[0])).toContain('answered 401, 1 span(s) refused: {"message":"Invalid public key"}')
  })

  it('says how many spans a partial success refused', async () => {
    fetchMock.mockImplementation(async () => Response.json({ partialSuccess: { rejectedSpans: 1, errorMessage: 'bad span' } }))
    await expect(sendSpans(config, 'agent-tool-call', [span, span])).resolves.toBe(false)
    expect(String(warned().mock.calls[0]?.[0])).toContain('1 of 2 span(s) refused: bad span')
  })

  it('never throws when Langfuse cannot be reached', async () => {
    fetchMock.mockRejectedValue(new Error('ECONNREFUSED'))
    await expect(sendSpans(config, 'agent-tool-call', [span])).resolves.toBe(false)
    expect(String(warned().mock.calls[0]?.[0])).toContain('1 span(s) not sent')
  })
})

describe('sendIngestion', () => {
  const client = (answer: unknown) => ({ api: { ingestion: { batch: vi.fn(async () => answer) } } }) as unknown as LangfuseClient
  const batch = {
    batch: [
      {
        type: 'score-create' as const,
        id: 'e1',
        timestamp: '2026-12-16T09:00:00.000Z',
        body: { id: 's1', traceId: 'a'.repeat(32), name: 'n', value: 1 },
      },
    ],
  }

  it('reads the errors a 207 carries instead of taking it for success', async () => {
    const refused = client({
      successes: [],
      errors: [{ id: 'e1', status: 400, message: 'Event type "trace-create" is not accepted by /api/public/ingestion' }],
    })
    await expect(sendIngestion(refused, 'freshness-lag-days', batch)).resolves.toBe(false)
    expect(String(warned().mock.calls[0]?.[0])).toContain('1 of 1 ingestion event(s) refused, first 400: Event type "trace-create" is not accepted')
  })

  it('answers true when every event was taken', async () => {
    await expect(sendIngestion(client({ successes: [{ id: 'e1', status: 201 }], errors: [] }), 'n', batch)).resolves.toBe(true)
    expect(console.warn).not.toHaveBeenCalled()
  })
})
