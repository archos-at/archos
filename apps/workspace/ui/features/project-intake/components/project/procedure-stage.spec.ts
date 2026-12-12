/**
 * @vitest-environment node
 */
import { describe, expect, test } from 'vitest'
import type { IntakeDecision, ProcedureDateView, ProcedureView } from '@/lib/project-intake/types'
import { dateDecisions, PROCEDURE_STAGES, stageDecisions, stageOf, type ProcedureStage } from './procedure-stage'

const date = (key: string, state: ProcedureDateView['state'] = 'open', value: string | null = null): ProcedureDateView => ({ key, state, value })

const procedure = (filed: Partial<ProcedureDateView> = {}, decided: Partial<ProcedureDateView> = {}): ProcedureView => ({
  filedOn: { ...date('filed_on@p1'), ...filed },
  decidedOn: { ...date('decided_on@p1'), ...decided },
  worksStartedOn: date('works_started_on@p1'),
})

interface Held {
  fact: string | null
  unknown: boolean
}

function applyTo(view: ProcedureView, decisions: readonly IntakeDecision[]): ProcedureView {
  const held = new Map<string, Held>(
    Object.values(view).map((entry: ProcedureDateView) => [
      entry.key,
      { fact: entry.state === 'confirmed' ? entry.value : null, unknown: entry.state === 'unknown' },
    ])
  )
  for (const decision of decisions) {
    const current = held.get(decision.key)
    if (!current) throw new Error(`no such key ${decision.key}`)
    if (decision.action === 'answer') held.set(decision.key, { ...current, fact: String(decision.value) })
    if (decision.action === 'unknown') held.set(decision.key, { ...current, unknown: true })
    if (decision.action === 'clear') held.set(decision.key, { fact: null, unknown: false })
  }
  const shown = (entry: ProcedureDateView): ProcedureDateView => {
    const now = held.get(entry.key) as Held
    if (now.fact !== null) return { key: entry.key, state: 'confirmed', value: now.fact }
    return { key: entry.key, state: now.unknown ? 'unknown' : 'open', value: null }
  }
  return { filedOn: shown(view.filedOn), decidedOn: shown(view.decidedOn), worksStartedOn: shown(view.worksStartedOn) }
}

const STARTS: Record<string, ProcedureView> = {
  'in planning': procedure(),
  'filed, no day': procedure({}, { state: 'confirmed', value: 'pending' }),
  'filed on a day': procedure({ state: 'confirmed', value: '2024-11-14' }, { state: 'confirmed', value: 'pending' }),
  'filed, day unknown': procedure({ state: 'unknown' }),
  'approved, decision day unknown': procedure({ state: 'confirmed', value: '2024-11-14' }, { state: 'unknown' }),
  'approved on a day': procedure({ state: 'confirmed', value: '2024-11-14' }, { state: 'confirmed', value: '2025-03-02' }),
}

const CHOSEN: readonly ProcedureStage[] = PROCEDURE_STAGES.filter((stage) => stage !== 'closed')

describe('stageOf', () => {
  test('a project with nothing said about its procedure is in planning', () => {
    expect(stageOf(procedure(), false)).toBe('planning')
    expect(stageOf(undefined, false)).toBe('planning')
  })

  test('the starting points read as the stage they name', () => {
    expect(Object.entries(STARTS).map(([name, view]) => [name, stageOf(view, false)])).toEqual([
      ['in planning', 'planning'],
      ['filed, no day', 'filed'],
      ['filed on a day', 'filed'],
      ['filed, day unknown', 'filed'],
      ['approved, decision day unknown', 'approved'],
      ['approved on a day', 'approved'],
    ])
  })

  test('an agent suggestion states nothing until a person takes it', () => {
    expect(stageOf(procedure({ state: 'suggested', value: '2024-11-14' }), false)).toBe('planning')
  })

  test('a closed project is closed whatever its procedure says', () => {
    expect(stageOf(procedure({ state: 'confirmed', value: '2024-11-14' }), true)).toBe('closed')
  })
})

describe('stageDecisions', () => {
  for (const [name, start] of Object.entries(STARTS))
    for (const to of CHOSEN)
      test(`${name} → ${to}: what is saved reads back as ${to}`, () => {
        expect(stageOf(applyTo(start, stageDecisions(start, to)), false)).toBe(to)
      })

  test('approved keeps a filing day given before, and keeps a decision day', () => {
    const filed = STARTS['filed on a day']
    const approved = applyTo(filed, stageDecisions(filed, 'approved'))
    expect(approved.filedOn).toEqual(filed.filedOn)
    expect(approved.decidedOn.state).toBe('unknown')
    expect(stageDecisions(STARTS['approved on a day'], 'approved')).toEqual([])
  })

  test('a decision day given once approved keeps it approved', () => {
    const approved = applyTo(STARTS['filed, no day'], stageDecisions(STARTS['filed, no day'], 'approved'))
    const dated = applyTo(approved, dateDecisions(approved.decidedOn, '2025-03-02'))
    expect(dated.decidedOn).toEqual({ key: 'decided_on@p1', state: 'confirmed', value: '2025-03-02' })
    expect(stageOf(dated, false)).toBe('approved')
  })

  test('filed records that the authority has not decided yet', () => {
    expect(stageDecisions(procedure(), 'filed')).toEqual([{ key: 'decided_on@p1', action: 'answer', value: 'pending' }])
    expect(stageDecisions(STARTS['filed, no day'], 'filed')).toEqual([])
  })
})

describe('dateDecisions', () => {
  test('a day answers the key, after taking back an earlier „not known“', () => {
    expect(dateDecisions(date('filed_on@p1'), '2024-11-14')).toEqual([{ key: 'filed_on@p1', action: 'answer', value: '2024-11-14' }])
    expect(dateDecisions(date('filed_on@p1', 'unknown'), '2024-11-14')).toEqual([
      { key: 'filed_on@p1', action: 'clear' },
      { key: 'filed_on@p1', action: 'answer', value: '2024-11-14' },
    ])
  })

  test("I don't know takes back a day given before, then marks it unknown", () => {
    expect(dateDecisions(date('filed_on@p1', 'confirmed', '2024-11-14'), 'unknown')).toEqual([
      { key: 'filed_on@p1', action: 'clear' },
      { key: 'filed_on@p1', action: 'unknown' },
    ])
    expect(dateDecisions(date('filed_on@p1'), 'unknown')).toEqual([{ key: 'filed_on@p1', action: 'unknown' }])
    expect(dateDecisions(date('filed_on@p1', 'unknown'), 'unknown')).toEqual([])
  })
})
