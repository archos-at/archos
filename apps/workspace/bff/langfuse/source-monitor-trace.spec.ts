/**
 * @vitest-environment node
 *
 * One source-monitor run as a Langfuse trace (ADR-0174): the trace carries the
 * run's counts, and each watched source a `freshness-lag-days` score, with
 * names and numbers only.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'


const { FRESHNESS_SCORE_NAME, SOURCE_MONITOR_TRACE_NAME, freshnessScores, sourceMonitorSpan } = await import('./source-monitor-trace')

const ids = { traceId: 'a'.repeat(32), spanId: 'b'.repeat(16) }

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('the run’s span', () => {
  it('tags the run with the deployment’s host and stack', () => {
    vi.stubEnv('WORKOS_REDIRECT_URI', 'https://app.example.test/api/auth/callback')
    vi.stubEnv('POSTHOG_DEPLOYMENT', 'prod')
    const run = { startedAt: 0, endedAt: 1, checked: 0, changed: 0, failed: 0, opened: 0, lags: [] }
    expect(sourceMonitorSpan(run, ids).attributes['langfuse.trace.tags']).toEqual([
      'feature:source-monitor',
      'app_host:app.example.test',
      'deployment:prod',
    ])
  })

  it('is the run as a trace of its own, and one freshness score per watched source on it', () => {
    let n = 0
    const run = {
      startedAt: Date.parse('2026-11-10T10:00:00Z'),
      endedAt: Date.parse('2026-11-10T10:00:02Z'),
      checked: 2,
      changed: 1,
      failed: 1,
      opened: 1,
      lags: [
        { recordId: 'source:xa-gazette', days: 0 },
        { recordId: 'source:xa-zoning', days: 3 },
      ],
    }
    const span = sourceMonitorSpan(run, ids)
    expect(span).toMatchObject({ traceId: ids.traceId, spanId: ids.spanId, name: SOURCE_MONITOR_TRACE_NAME })
    expect(span.parentSpanId).toBeUndefined()
    expect(span.attributes).toMatchObject({
      'langfuse.trace.name': SOURCE_MONITOR_TRACE_NAME,
      'langfuse.trace.tags': ['feature:source-monitor', 'error:source'],
      'langfuse.trace.metadata.checked': 2,
      'langfuse.trace.metadata.changed': 1,
      'langfuse.trace.metadata.failed': 1,
      'langfuse.trace.metadata.opened': 1,
      'langfuse.trace.metadata.duration_ms': 2000,
    })
    const scores = freshnessScores(run, ids.traceId, () => `event-${(n += 1)}`).batch
    expect(scores.map((score) => score.type)).toEqual(['score-create', 'score-create'])
    expect(scores.map((score) => score.body)).toEqual([
      expect.objectContaining({ traceId: ids.traceId, name: FRESHNESS_SCORE_NAME, value: 0, dataType: 'NUMERIC', comment: 'source:xa-gazette' }),
      expect.objectContaining({ name: 'freshness-lag-days', value: 3, comment: 'source:xa-zoning' }),
    ])
  })
})
