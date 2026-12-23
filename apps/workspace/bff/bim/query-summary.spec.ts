/**
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest'
import { healthScore } from './health-score'
import { renderSummary } from './query-summary'
import type { BimHealth, BimIssue } from './validate'

const issue = (overrides: Partial<BimIssue>): BimIssue => ({
  rule: 'spatial-orphan-elements',
  stage: 'spatial',
  severity: 'error',
  count: 291,
  total: 3735,
  sampleGlobalIds: [],
  detail: null,
  ...overrides,
})

const healthOf = (found: BimIssue): BimHealth => ({
  issues: [found],
  score: healthScore([found]),
  totals: { error: 0, warning: 0, info: 0, [found.severity]: 1 },
})

const summaryOf = (health: BimHealth): string =>
  renderSummary({ op: 'health' }, { op: 'health', model: { id: 'm', filename: 'haus.ifc', schema: 'IFC4', elementCount: 3735 }, health })

describe('the health summary', () => {
  it('names the open errors beside the score they cap', () => {
    expect(summaryOf(healthOf(issue({})))).toBe(
      'Modellprüfung 66/100 (1 Fehler offen, daher unter 70): spatial-orphan-elements (error, 291/3735).'
    )
  })

  it('says that no error is open when only a warning was found', () => {
    expect(
      summaryOf(healthOf(issue({ rule: 'spatial-element-above-storey', severity: 'warning', count: 10, total: 10 })))
    ).toBe('Modellprüfung 95/100 (kein Fehler offen): spatial-element-above-storey (warning, 10/10).')
  })
})
