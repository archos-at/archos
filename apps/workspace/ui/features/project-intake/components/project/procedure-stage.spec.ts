/**
 * @vitest-environment node
 */
import { describe, expect, test } from 'vitest'
import type { ProcedureDateView, ProcedureView } from '@/lib/project-intake/types'
import { dateDecisions, stageDecisions, stageOf } from './procedure-stage'

const date = (key: string, state: ProcedureDateView['state'] = 'open', value: string | null = null): ProcedureDateView => ({ key, state, value })

const procedure = (filed: Partial<ProcedureDateView> = {}, decided: Partial<ProcedureDateView> = {}): ProcedureView => ({
  filedOn: { ...date('filed_on@p1'), ...filed },
  decidedOn: { ...date('decided_on@p1'), ...decided },
  worksStartedOn: date('works_started_on@p1'),
})

describe('stageOf', () => {
  test('a project with nothing said about its procedure is in planning', () => {
    expect(stageOf(procedure(), false)).toBe('planning')
    expect(stageOf(undefined, false)).toBe('planning')
  })

  test('a filing day, an unknown filing day or a pending decision says it was filed', () => {
    expect(stageOf(procedure({ state: 'confirmed', value: '2024-11-14' }), false)).toBe('filed')
    expect(stageOf(procedure({ state: 'unknown' }), false)).toBe('filed')
    expect(stageOf(procedure({}, { state: 'confirmed', value: 'pending' }), false)).toBe('filed')
  })

  test('a decision day, or a decision whose day is not known, says it was approved', () => {
    expect(stageOf(procedure({ state: 'confirmed', value: '2024-11-14' }, { state: 'confirmed', value: '2025-03-02' }), false)).toBe('approved')
    expect(stageOf(procedure({}, { state: 'unknown' }), false)).toBe('approved')
  })

  test('an agent suggestion states nothing until a person takes it', () => {
    expect(stageOf(procedure({ state: 'suggested', value: '2024-11-14' }), false)).toBe('planning')
  })

  test('a closed project is closed whatever its procedure says', () => {
    expect(stageOf(procedure({ state: 'confirmed', value: '2024-11-14' }), true)).toBe('closed')
  })
})

describe('stageDecisions', () => {
  test('filed records that the authority has not decided yet', () => {
    expect(stageDecisions(procedure(), 'filed')).toEqual([{ key: 'decided_on@p1', action: 'answer', value: 'pending' }])
    expect(stageDecisions(procedure({}, { state: 'confirmed', value: 'pending' }), 'filed')).toEqual([])
  })

  test('approved takes back the pending decision, so the decision day can be given', () => {
    expect(stageDecisions(procedure({}, { state: 'confirmed', value: 'pending' }), 'approved')).toEqual([{ key: 'decided_on@p1', action: 'clear' }])
    expect(stageDecisions(procedure(), 'approved')).toEqual([])
  })

  test('planning takes back what the procedure held', () => {
    expect(stageDecisions(procedure({ state: 'confirmed', value: '2024-11-14' }, { state: 'unknown' }), 'planning')).toEqual([
      { key: 'filed_on@p1', action: 'clear' },
      { key: 'decided_on@p1', action: 'clear' },
    ])
  })
})

describe('dateDecisions', () => {
  test('a day answers the key', () => {
    expect(dateDecisions(date('filed_on@p1'), '2024-11-14')).toEqual([{ key: 'filed_on@p1', action: 'answer', value: '2024-11-14' }])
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
