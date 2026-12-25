/**
 * @vitest-environment node
 */
import { webcrypto } from 'node:crypto'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { recordOperationCalled } from '@/lib/agent-api/telemetry'
import type { AgentPrincipal } from '@/lib/agent-api/principal'
import {
  TOOL_CALL_TRACE_NAME,
  type ToolCallRecord,
  deploymentTags,
  doorCallTrace,
  recordToolCallTrace,
  toolCallSpan,
  traceIdOf,
  traceparentOf,
} from './tool-call-trace'

const ids = { traceId: 'a'.repeat(32), spanId: 'b'.repeat(16) }

const call: ToolCallRecord = {
  operation: 'project-rename',
  domain: 'projects',
  door: 'piloti',
  decision: 'propose',
  status: 202,
  startedAt: Date.parse('2026-10-21T09:00:00.000Z'),
  endedAt: Date.parse('2026-10-21T09:00:00.120Z'),
  clientId: null,
  organizationId: 'org_1',
  userId: 'user_1',
  conversationId: 'conv_1',
}

beforeAll(() => {
  vi.stubGlobal('crypto', webcrypto)
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('toolCallSpan', () => {
  it('is one agent-tool-call trace whose root is a TOOL observation named for the operation', () => {
    const span = toolCallSpan(call, ids)
    expect(span).toMatchObject({
      traceId: ids.traceId,
      spanId: ids.spanId,
      name: 'mcp.project-rename',
      startedAt: call.startedAt,
      endedAt: call.endedAt,
    })
    expect(span.parentSpanId).toBeUndefined()
    expect(span.attributes).toMatchObject({
      'langfuse.trace.name': TOOL_CALL_TRACE_NAME,
      'langfuse.trace.tags': ['feature:agent-mcp', 'door:piloti', 'decision:propose'],
      'langfuse.session.id': 'conv_1',
      'langfuse.observation.type': 'tool',
      'langfuse.observation.level': 'DEFAULT',
      'langfuse.observation.metadata.operation': 'project-rename',
      'langfuse.observation.metadata.domain': 'projects',
      'langfuse.observation.metadata.door': 'piloti',
      'langfuse.observation.metadata.decision': 'propose',
      'langfuse.observation.metadata.status': 202,
      'langfuse.observation.metadata.duration_ms': 120,
      'langfuse.trace.metadata.operation': 'project-rename',
    })
  })

  it('names the value a call ran, op#variant for a merged operation, the operation itself otherwise', () => {
    const merged = toolCallSpan({ ...call, operation: 'document-get', variant: 'list' }, ids).attributes
    expect(merged['langfuse.observation.metadata.value']).toBe('document-get#list')
    expect(toolCallSpan(call, ids).attributes['langfuse.observation.metadata.value']).toBe('project-rename')
    expect(toolCallSpan({ ...call, operation: null }, ids).attributes['langfuse.observation.metadata.value']).toBe('unknown')
  })

  it('says whether the door answered or refused, and with which problem code', () => {
    const answered = toolCallSpan({ ...call, status: 200 }, ids).attributes
    expect(answered['langfuse.observation.metadata.outcome']).toBe('answered')
    expect(answered).not.toHaveProperty('langfuse.observation.metadata.problem_code')
    const refused = toolCallSpan({ ...call, decision: 'refused', status: 404, problemCode: 'UNKNOWN_OPERATION' }, ids).attributes
    expect(refused).toMatchObject({
      'langfuse.observation.metadata.outcome': 'refused',
      'langfuse.observation.metadata.problem_code': 'UNKNOWN_OPERATION',
    })
    expect(toolCallSpan({ ...call, status: 502 }, ids).attributes['langfuse.observation.metadata.problem_code']).toBe('HTTP_502')
  })

  it('marks a look that showed nothing, though the call itself was answered', () => {
    const said = 'There is no file at `/drafts/Deck.pptx`.'
    expect(toolCallSpan({ ...call, operation: 'document-look', status: 200, notShown: said }, ids).attributes).toMatchObject({
      'langfuse.observation.metadata.outcome': 'not_shown',
      'langfuse.observation.level': 'WARNING',
      'langfuse.observation.status_message': said,
    })
  })

  it('carries a counted look’s budget as metadata', () => {
    const looks = { look_period: 'turn', looks_used: 3, looks_left: 9, whole_pages_left: 2, contact_sheets_left: 3 }
    const attributes = toolCallSpan({ ...call, operation: 'document-look', status: 200, looks }, ids).attributes
    expect(attributes).toMatchObject({
      'langfuse.observation.metadata.look_period': 'turn',
      'langfuse.observation.metadata.looks_used': 3,
      'langfuse.observation.metadata.looks_left': 9,
      'langfuse.observation.metadata.whole_pages_left': 2,
      'langfuse.observation.metadata.contact_sheets_left': 3,
    })
    expect(toolCallSpan(call, ids).attributes).not.toHaveProperty('langfuse.observation.metadata.looks_left')
  })

  it('carries the input and the compact output a door call was given, clipped, and none when it had none', () => {
    const observed = { ...call, operation: 'law-lookup', input: { question: 'Abstand?' }, output: { hits: 2, laws: ['NÖ BO 2014'] } }
    expect(toolCallSpan(observed, ids).attributes).toMatchObject({
      'langfuse.observation.input': '{"question":"Abstand?"}',
      'langfuse.observation.output': '{"hits":2,"laws":["NÖ BO 2014"]}',
    })
    expect(toolCallSpan(call, ids).attributes).not.toHaveProperty('langfuse.observation.input')
    const long = toolCallSpan({ ...observed, input: { question: 'x'.repeat(20_000) } }, ids).attributes['langfuse.observation.input']
    expect(String(long).length).toBeLessThanOrEqual(16_000)
  })

  it('names an A2A door call for its door', () => {
    const a2a: ToolCallRecord = { ...call, operation: 'agent-ask-create', domain: 'conversations', door: 'a2a', decision: 'run' }
    const span = toolCallSpan(a2a, ids)
    expect(span.name).toBe('a2a.agent-ask-create')
    expect(span.attributes).toMatchObject({
      'langfuse.trace.tags': expect.arrayContaining(['door:a2a']),
      'langfuse.observation.metadata.door': 'a2a',
    })
  })

  it('names nobody unless identity attributes are on, and never carries the agent’s own text', () => {
    const unknown = toolCallSpan({ ...call, operation: null, decision: 'refused', status: 404 }, ids)
    expect(JSON.stringify(unknown)).not.toContain('user_1')
    expect(unknown).toMatchObject({
      name: 'mcp.unknown',
      attributes: { 'langfuse.observation.level': 'WARNING', 'langfuse.observation.status_message': 'HTTP 404 http_404' },
    })
    expect(unknown.failed).toBeUndefined()
    expect(toolCallSpan({ ...call, status: 502 }, ids)).toMatchObject({ failed: 'HTTP 502', attributes: { 'langfuse.observation.level': 'ERROR' } })

    vi.stubEnv('TRACE_IDENTITY_ATTRIBUTES', 'true')
    expect(toolCallSpan(call, ids).attributes).toMatchObject({
      'langfuse.user.id': 'user_1',
      'langfuse.trace.tags': expect.arrayContaining(['org:org_1']),
    })
  })

  it('files the trace under the deployment’s environment and release', () => {
    vi.stubEnv('APP_ENV', 'Staging EU')
    vi.stubEnv('GIT_SHA', 'abc123')
    expect(toolCallSpan(call, ids).attributes).toMatchObject({ 'langfuse.environment': 'staging-eu', 'langfuse.release': 'abc123' })
  })

  it('tags the trace with the deployment’s host, since staging and production share APP_ENV=production', () => {
    vi.stubEnv('WORKOS_REDIRECT_URI', 'https://app.dev.example.test/api/auth/callback')
    expect(toolCallSpan(call, ids).attributes['langfuse.trace.tags']).toEqual(
      expect.arrayContaining(['feature:agent-mcp', 'app_host:app.dev.example.test']),
    )
  })

  it('tags the trace with the deployment’s stack beside its host, and with neither when both are unset', () => {
    vi.stubEnv('WORKOS_REDIRECT_URI', 'https://app.example.test/api/auth/callback')
    vi.stubEnv('POSTHOG_DEPLOYMENT', ' prod ')
    expect(deploymentTags()).toEqual(['app_host:app.example.test', 'deployment:prod'])
    expect(toolCallSpan(call, ids).attributes['langfuse.trace.tags']).toEqual(expect.arrayContaining(['deployment:prod']))

    vi.stubEnv('POSTHOG_DEPLOYMENT', '  ')
    expect(deploymentTags()).toEqual(['app_host:app.example.test'])
    expect(deploymentTags(null, null)).toEqual([])
  })
})

describe('the door call’s trace context', () => {
  it('is a W3C traceparent naming the TOOL observation, so a backend step nests under it', () => {
    const trace = doorCallTrace()
    expect(trace.traceId).toMatch(/^[0-9a-f]{32}$/)
    expect(trace.spanId).toMatch(/^[0-9a-f]{16}$/)
    expect(traceIdOf(traceparentOf(trace))).toBe(trace.traceId)
    expect(traceparentOf(ids)).toBe(`00-${ids.traceId}-${ids.spanId}-01`)
  })
})

describe('posting', () => {
  const fetchMock = vi.fn<typeof fetch>()

  beforeEach(() => {
    fetchMock.mockReset()
    fetchMock.mockImplementation(async () => Response.json({}))
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.stubGlobal('crypto', webcrypto)
  })

  it('sends nothing when Langfuse is not configured', async () => {
    await recordToolCallTrace(call)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('sends one OTLP span for each tool call the agent door records, under the ids the call forwarded', async () => {
    vi.stubEnv('LANGFUSE_PUBLIC_KEY', 'pk')
    vi.stubEnv('LANGFUSE_SECRET_KEY', 'sk') // pragma: allowlist secret
    vi.stubEnv('LANGFUSE_HOST', 'http://langfuse-web:3000')
    const principal = {
      actor: 'external_agent',
      credential: 'person',
      clientId: 'client_1',
      scopes: [],
      session: { userId: 'user_1', organizationId: 'org_1' },
    } as unknown as AgentPrincipal

    recordOperationCalled({ principal }, {
      operation: 'project-list',
      domain: 'projects',
      decision: 'run',
      status: 200,
      startedAt: Date.now() - 5,
      trace: ids,
    })
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))

    const [url, init] = fetchMock.mock.calls[0] as [string | URL, RequestInit]
    expect(String(url)).toBe('http://langfuse-web:3000/api/public/otel/v1/traces')
    expect((init.headers as Record<string, string>).authorization).toBe(`Basic ${Buffer.from('pk:sk').toString('base64')}`)
    const sent = JSON.parse(String(init.body)) as {
      resourceSpans: { scopeSpans: { spans: { traceId: string; spanId: string; name: string; attributes: { key: string; value: unknown }[] }[] }[] }[]
    }
    const [span] = sent.resourceSpans[0]!.scopeSpans[0]!.spans
    expect(span).toMatchObject({ traceId: ids.traceId, spanId: ids.spanId, name: 'mcp.project-list' })
    expect(span!.attributes).toEqual(
      expect.arrayContaining([
        { key: 'langfuse.trace.name', value: { stringValue: TOOL_CALL_TRACE_NAME } },
        { key: 'langfuse.observation.type', value: { stringValue: 'tool' } },
        { key: 'langfuse.observation.metadata.client_id', value: { stringValue: 'client_1' } },
      ]),
    )
  })
})

describe('a caller’s W3C trace context', () => {
  it('is kept as client_trace_id, never as our trace id, so a caller cannot rewrite a trace it names', () => {
    expect(traceIdOf('00-daf12afab6900789c3ab89274a2a360f-f1ac1027947a45e6-01')).toBe('daf12afab6900789c3ab89274a2a360f')
    const span = toolCallSpan({ ...call, traceparent: '00-daf12afab6900789c3ab89274a2a360f-f1ac1027947a45e6-01' }, ids)
    expect(span.traceId).toBe(ids.traceId)
    expect(span.attributes['langfuse.trace.metadata.client_trace_id']).toBe('daf12afab6900789c3ab89274a2a360f')
  })

  it('is ignored when it is malformed or all zeros', () => {
    expect(traceIdOf('not-a-traceparent')).toBeNull()
    expect(traceIdOf('00-00000000000000000000000000000000-f1ac1027947a45e6-01')).toBeNull()
    expect(traceIdOf(undefined)).toBeNull()
  })
})
