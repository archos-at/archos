import 'server-only'

import { langfuseApiConfig } from './config'
import { type LangfuseSpan, randomSpanId, sendSpans } from './export'
import { environment, prefixed } from './tool-call-trace'

export const MAIL_SUGGESTION_EVENT_NAME = 'inbound-mail-suggestion'
export const FILING_FIT_TRACE_NAME = 'filing-fit'

export interface MailSuggestionTraceRecord {
  traceId: string
  mailId: string
  status: 'suggested' | 'failed'
  reason: string | null
  asked: number
  stored: number
  willRetry: boolean
  at: Date
}

export function mailSuggestionSpan(record: MailSuggestionTraceRecord, spanId: string): LangfuseSpan {
  const env = environment()
  const at = record.at.getTime()
  return {
    traceId: record.traceId,
    spanId,
    name: MAIL_SUGGESTION_EVENT_NAME,
    startedAt: at,
    endedAt: at,
    attributes: {
      'langfuse.trace.name': FILING_FIT_TRACE_NAME,
      'langfuse.observation.type': 'event',
      'langfuse.observation.level': record.status === 'failed' ? 'ERROR' : 'DEFAULT',
      ...(record.reason ? { 'langfuse.observation.status_message': record.reason } : {}),
      ...(env ? { 'langfuse.environment': env } : {}),
      ...prefixed('langfuse.observation.metadata.', {
        mail_id: record.mailId,
        status: record.status,
        reason: record.reason ?? '',
        asked: record.asked,
        stored: record.stored,
        will_retry: record.willRetry,
      }),
    },
    ...(record.status === 'failed' && record.reason ? { failed: record.reason } : {}),
  }
}

export async function recordMailSuggestionOutcome(record: MailSuggestionTraceRecord): Promise<void> {
  const config = langfuseApiConfig()
  if (!config) return
  try {
    await sendSpans(config, MAIL_SUGGESTION_EVENT_NAME, [mailSuggestionSpan(record, randomSpanId())])
  } catch (error) {
    console.warn(`[Langfuse] inbound-mail suggestion outcome failed for mail ${record.mailId} (non-fatal):`, error)
  }
}
