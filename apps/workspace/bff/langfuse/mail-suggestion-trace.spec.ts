/**
 * @vitest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  FILING_FIT_TRACE_NAME,
  MAIL_SUGGESTION_EVENT_NAME,
  mailSuggestionSpan,
  recordMailSuggestionOutcome,
  type MailSuggestionTraceRecord,
} from './mail-suggestion-trace'

const TRACE = 'abcdef0123456789abcdef0123456789'

const record = (patch: Partial<MailSuggestionTraceRecord> = {}): MailSuggestionTraceRecord => ({
  traceId: TRACE,
  mailId: 'mail-1',
  status: 'failed',
  reason: 'llm_response_malformed',
  asked: 0,
  stored: 0,
  willRetry: true,
  at: new Date('2026-11-19T09:00:00.000Z'),
  ...patch,
})

const fetchMock = vi.fn<typeof fetch>()

beforeEach(() => {
  fetchMock.mockImplementation(async () => Response.json({}))
  vi.stubGlobal('fetch', fetchMock)
  vi.stubEnv('LANGFUSE_PUBLIC_KEY', 'pk-lf-1')
  vi.stubEnv('LANGFUSE_SECRET_KEY', 'sk-lf-1')
  vi.stubEnv('LANGFUSE_HOST', 'http://langfuse-web:3000')
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('mailSuggestionSpan', () => {
  it('puts a failure on the generation’s trace as an ERROR event, with the mail id to search by, and keeps the trace’s name', () => {
    const span = mailSuggestionSpan(record(), 'b'.repeat(16))
    expect(span).toMatchObject({ traceId: TRACE, spanId: 'b'.repeat(16), name: MAIL_SUGGESTION_EVENT_NAME, failed: 'llm_response_malformed' })
    expect(span.attributes).toMatchObject({
      'langfuse.trace.name': FILING_FIT_TRACE_NAME,
      'langfuse.observation.type': 'event',
      'langfuse.observation.level': 'ERROR',
      'langfuse.observation.status_message': 'llm_response_malformed',
      'langfuse.observation.metadata.mail_id': 'mail-1',
      'langfuse.observation.metadata.status': 'failed',
      'langfuse.observation.metadata.will_retry': true,
    })
  })
})

describe('recordMailSuggestionOutcome', () => {
  it('sends one span over OTLP, and never throws when Langfuse fails', async () => {
    await recordMailSuggestionOutcome(record())
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('http://langfuse-web:3000/api/public/otel/v1/traces')
    fetchMock.mockRejectedValueOnce(new Error('down'))
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    await expect(recordMailSuggestionOutcome(record())).resolves.toBeUndefined()
  })

  it('sends nothing without Langfuse configured', async () => {
    vi.stubEnv('LANGFUSE_PUBLIC_KEY', '')
    await recordMailSuggestionOutcome(record())
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
