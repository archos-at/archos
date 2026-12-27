import 'server-only'

import { langfuseApiConfig } from './config'
import { type LangfuseSpan, randomSpanId, randomTraceId, sendIngestion, sendSpans } from './export'
import { clientFor } from './feedback-score'
import { deploymentTags, environment, traceAttributes } from './tool-call-trace'

export const SOURCE_MONITOR_TRACE_NAME = 'source-monitor'
export const FRESHNESS_SCORE_NAME = 'freshness-lag-days'

export interface SourceMonitorRun {
  startedAt: number
  endedAt: number
  checked: number
  changed: number
  failed: number
  opened: number
  lags: { recordId: string; days: number }[]
}

type Client = ReturnType<typeof clientFor>
type IngestionBatch = Parameters<Client['api']['ingestion']['batch']>[0]

export function sourceMonitorSpan(run: SourceMonitorRun, ids: { traceId: string; spanId: string }): LangfuseSpan {
  return {
    traceId: ids.traceId,
    spanId: ids.spanId,
    name: SOURCE_MONITOR_TRACE_NAME,
    startedAt: run.startedAt,
    endedAt: run.endedAt,
    attributes: {
      ...traceAttributes({
        name: SOURCE_MONITOR_TRACE_NAME,
        tags: ['feature:source-monitor', ...(run.failed > 0 ? ['error:source'] : []), ...deploymentTags()],
        metadata: {
          checked: run.checked,
          changed: run.changed,
          failed: run.failed,
          opened: run.opened,
          duration_ms: run.endedAt - run.startedAt,
        },
      }),
      'langfuse.observation.type': 'span',
      ...(run.failed > 0 ? { 'langfuse.observation.level': 'WARNING' } : {}),
    },
  }
}

export function freshnessScores(run: SourceMonitorRun, traceId: string, eventId: () => string): IngestionBatch {
  const env = environment()
  const timestamp = new Date(run.startedAt).toISOString()
  return {
    batch: run.lags.map((lag) => ({
      type: 'score-create' as const,
      id: eventId(),
      timestamp,
      body: {
        id: eventId(),
        traceId,
        name: FRESHNESS_SCORE_NAME,
        value: lag.days,
        dataType: 'NUMERIC' as const,
        comment: lag.recordId,
        ...(env ? { environment: env } : {}),
      },
    })),
  }
}

export async function recordSourceMonitorRun(run: SourceMonitorRun): Promise<void> {
  const config = langfuseApiConfig()
  if (!config) return
  try {
    const ids = { traceId: randomTraceId(), spanId: randomSpanId() }
    await sendSpans(config, SOURCE_MONITOR_TRACE_NAME, [sourceMonitorSpan(run, ids)])
    await sendIngestion(clientFor(config), FRESHNESS_SCORE_NAME, freshnessScores(run, ids.traceId, () => crypto.randomUUID()))
  } catch (error) {
    console.warn('[Langfuse] source monitor trace failed (non-fatal):', error)
  }
}
