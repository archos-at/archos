/**
 * @vitest-environment node
 */
import * as api from '@opentelemetry/api'
import * as sdk from '@opentelemetry/sdk-trace'
import { describe, expect, it } from 'vitest'
import { buildTracerProvider, redactLinkTokens, requestSampler, shouldRecordRequest } from './otel-traces.js'

describe('shouldRecordRequest', () => {
  it.each(['/api/projects', '/api/projects/42?include=members', '/projects/42', '/', '/api/healthcheck-report'])(
    'records %s, a request someone reads a trace of',
    (target) => {
      expect(shouldRecordRequest(target)).toBe(true)
    },
  )

  it.each([
    ['a liveness probe', '/healthz'],
    ['the BFF probe', '/api/healthz'],
    ['the health route', '/api/health'],
    ['a Next asset', '/_next/static/chunks/main.js'],
    ['an image optimisation', '/_next/image?url=%2Flogo.png&w=64'],
    ['the PostHog proxy', '/ingest/e/?ip=1'],
    ['a static file', '/robots.txt'],
    ['the favicon', '/favicon.ico'],
    ['nothing', undefined],
  ])('drops %s', (_what, target) => {
    expect(shouldRecordRequest(target)).toBe(false)
  })
})

describe('requestSampler', () => {
  const sampler = requestSampler(sdk, api)
  const decide = (context, target) =>
    sampler.shouldSample(context, 'trace', 'GET', api.SpanKind.SERVER, target ? { 'http.target': target } : {}, [])
      .decision
  const under = (traceFlags) =>
    api.trace.setSpanContext(api.ROOT_CONTEXT, {
      traceId: '0af7651916cd43dd8448eb211c80319c',
      spanId: 'b7ad6b7169203331',
      traceFlags,
    })

  it('decides a root span by its request', () => {
    expect(decide(api.ROOT_CONTEXT, '/api/projects')).toBe(sdk.SamplingDecision.RECORD_AND_SAMPLED)
    expect(decide(api.ROOT_CONTEXT, '/healthz')).toBe(sdk.SamplingDecision.NOT_RECORD)
  })

  it('drops a root span that is no request at all', () => {
    expect(decide(api.ROOT_CONTEXT, undefined)).toBe(sdk.SamplingDecision.NOT_RECORD)
  })

  it('lets a child follow its parent, whatever it carries', () => {
    expect(decide(under(api.TraceFlags.SAMPLED), undefined)).toBe(sdk.SamplingDecision.RECORD_AND_SAMPLED)
    expect(decide(under(api.TraceFlags.NONE), '/api/projects')).toBe(sdk.SamplingDecision.NOT_RECORD)
  })
})

describe('buildTracerProvider', () => {
  it('exports a kept request with its children, and nothing of a dropped one', async () => {
    const exporter = new sdk.InMemorySpanExporter()
    const provider = buildTracerProvider(sdk, api, { exporter })
    const tracer = provider.getTracer('next.js')
    for (const target of ['/api/projects', '/api/healthz']) {
      const root = tracer.startSpan(`GET ${target}`, { attributes: { 'http.target': target } })
      tracer.startSpan('fetch POST', {}, api.trace.setSpan(api.ROOT_CONTEXT, root)).end()
      root.end()
    }
    await provider.forceFlush()
    expect(exporter.getFinishedSpans().map((s) => s.name).sort()).toEqual(['GET /api/projects', 'fetch POST'])
    await provider.shutdown()
  })
})

describe('redactLinkTokens', () => {
  it('replaces an upload link token wherever it stands in the query', () => {
    expect(redactLinkTokens('/api/documents/upload-links/6f1c?token=fake.sig')).toBe('/api/documents/upload-links/6f1c?token=REDACTED')
    expect(redactLinkTokens('https://app.example/x?a=1&token=fake.sig&b=2')).toBe('https://app.example/x?a=1&token=REDACTED&b=2')
    expect(redactLinkTokens('token=fake.sig')).toBe('token=REDACTED')
  })

  it('replaces the token of a guest link, in the address sent out and in the one it is rewritten to', () => {
    expect(redactLinkTokens('/g/fakeguest')).toBe('/g/REDACTED')
    expect(redactLinkTokens('https://app.example/g/fakeguest?utm=1')).toBe('https://app.example/g/REDACTED?utm=1')
    expect(redactLinkTokens('/api/guest/enter/fakeguest')).toBe('/api/guest/enter/REDACTED')
    expect(redactLinkTokens('/api/guest/review/items/42')).toBe('/api/guest/review/items/42')
    expect(redactLinkTokens('/api/files/g/42')).toBe('/api/files/g/42')
  })

  it('leaves a URL without one, and a parameter that only ends in token, as it is', () => {
    expect(redactLinkTokens('/api/projects/42?include=members')).toBe('/api/projects/42?include=members')
    expect(redactLinkTokens('/x?csrftoken=1')).toBe('/x?csrftoken=1')
    expect(redactLinkTokens(undefined)).toBe(undefined)
  })
})

describe('the exported spans', () => {
  it('carry no upload link token in their URL attributes', async () => {
    const exporter = new sdk.InMemorySpanExporter()
    const provider = buildTracerProvider(sdk, api, { exporter })
    const target = '/api/documents/upload-links/6f1c?token=fakepayload.fakesig'
    provider
      .getTracer('next.js')
      .startSpan('PUT /api/documents/upload-links/[id]', {
        attributes: { 'http.target': target, 'http.url': `https://app.example${target}` },
      })
      .end()
    await provider.forceFlush()
    const [span] = exporter.getFinishedSpans()
    expect(span.attributes['http.target']).toBe('/api/documents/upload-links/6f1c?token=REDACTED')
    expect(span.attributes['http.url']).toBe('https://app.example/api/documents/upload-links/6f1c?token=REDACTED')
    expect(JSON.stringify(span.attributes)).not.toContain('fakesig')
    await provider.shutdown()
  })

  it('carry no guest link token in their URL attributes', async () => {
    const exporter = new sdk.InMemorySpanExporter()
    const provider = buildTracerProvider(sdk, api, { exporter })
    const tracer = provider.getTracer('next.js')
    for (const target of ['/g/fakeguest', '/api/guest/enter/fakeguest']) {
      tracer.startSpan('GET', { attributes: { 'http.target': target } }).end()
    }
    await provider.forceFlush()
    expect(exporter.getFinishedSpans().map((span) => span.attributes['http.target'])).toEqual([
      '/g/REDACTED',
      '/api/guest/enter/REDACTED',
    ])
    await provider.shutdown()
  })
})
