import { describe, expect, it } from 'vitest'
import type { BimRuleResultWithConfirmation } from '@/lib/bim/rules'
import { checkCut, checkFindings } from './check-stage'

const verdict = (globalId: string, storeyName: string, status: 'fail' | 'undecidable') => ({ globalId, name: globalId, storeyName, status, reading: '' })
const rule = (ruleId: string, failures: string[], unknowns: string[]) =>
  ({
    ruleId,
    failures: failures.map((id) => verdict(id, 'EG', 'fail')),
    unknowns: unknowns.map((id) => verdict(id, 'OG', 'undecidable')),
  }) as unknown as BimRuleResultWithConfirmation

const WORDS = { source: () => 'OIB 4, Punkt 3', required: () => 'Gefordert: 0,80 m', undecidable: 'Angabe fehlt' }

const FLOORS: Record<string, number> = { EG: 0, OG: 3 }
const floorOf = (storey: string | null) => (storey === null ? null : (FLOORS[storey] ?? null))

describe('checkFindings', () => {
  it('counts through every open requirement, what fails before what cannot be decided', () => {
    const found = checkFindings([rule('doors', ['a', 'b'], ['c']), rule('walls', ['d'], [])], WORDS)
    expect(found.map(({ number, globalId, ruleId, status }) => [number, globalId, ruleId, status])).toEqual([
      [1, 'a', 'doors', 'fail'],
      [2, 'b', 'doors', 'fail'],
      [3, 'c', 'doors', 'info'],
      [4, 'd', 'walls', 'fail'],
    ])
  })
})

describe('the note a finding is handed on with', () => {
  it('says where, how much is missing, what is required and by what', () => {
    const measured = rule('doors', ['T-05'], [])
    measured.failures[0] = { ...measured.failures[0], measured: '0,70 m', misses: '10 cm zu schmal' }
    expect(checkFindings([measured], WORDS)[0].note).toBe('T-05, EG: 0,70 m, 10 cm zu schmal. Gefordert: 0,80 m. OIB 4, Punkt 3')
  })
})

describe('checkCut', () => {
  const [low, high] = checkFindings([rule('doors', ['a'], ['b'])], WORDS)

  it('cuts just over the floor the findings share', () => {
    expect(checkCut([high], floorOf)).toEqual({ atMetres: 4, flipped: false })
  })

  it('leaves the building whole over several floors, or when the floor is not known', () => {
    expect(checkCut([low, high], floorOf)).toBeNull()
    expect(checkCut([{ ...low, storeyName: 'KG' }], floorOf)).toBeNull()
    expect(checkCut([], floorOf)).toBeNull()
  })
})
