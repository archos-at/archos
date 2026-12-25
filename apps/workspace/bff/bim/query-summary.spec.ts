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

describe('the property list', () => {
  const MODEL = { id: 'm', filename: 'haus.ifc', schema: 'IFC4', elementCount: 12_000 }
  const officeSet = { set: 'Buero_Wand', name: 'Aufbau', source: 'property' as const, elements: 20, values: [] }
  const listed = (ifcType: string | undefined, properties: (typeof officeSet)[], propertyScan: { scanned: number; total: number; complete: boolean }) =>
    renderSummary({ op: 'properties', ifcType, maxValues: 10 }, { op: 'properties', model: MODEL, properties, propertyScan })

  it('speaks of the model only when the whole model was asked about', () => {
    expect(listed(undefined, [], { scanned: 19, total: 19, complete: true })).toBe('Das Modell enthält keine Property Sets.')
  })

  it('says of a type that the model has none of it, or that its elements carry no sets', () => {
    expect(listed('IfcRailing', [], { scanned: 0, total: 0, complete: false })).toBe('Das Modell enthält keine Bauteile vom Typ IfcRailing.')
    expect(listed('IfcRailing', [], { scanned: 4, total: 4, complete: true })).toBe('Die Bauteile vom Typ IfcRailing tragen keine Property Sets.')
  })

  it('never calls the names of a sample complete', () => {
    const summary = listed(undefined, [officeSet], { scanned: 600, total: 12_000, complete: false })
    expect(summary).toContain('Stichprobe von 600 der 12000 Bauteile')
    expect(summary).toContain('Die Liste kann unvollständig sein')
    expect(summary).toContain('ifcType')
    expect(listed('IfcWall', [], { scanned: 200, total: 9_000, complete: false })).toBe(
      'Keine Merkmale in einer Stichprobe von 200 der 9000 Bauteile vom Typ IfcWall. Andere Bauteile können welche tragen.'
    )
  })
})
