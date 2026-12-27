// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { assertedNumbers, assertionRelation } from './consolidation'

describe('assertedNumbers', () => {
  it('reads a point as grouping thousands only behind a digit other than zero', () => {
    expect(assertedNumbers('1.200 m², 12.500,5 m³, 0.500 m, 0,125 W/m²K')).toEqual(['1200', '12500.5', '0.5', '0.125'])
  })
})

describe('assertionRelation', () => {
  it('sees the same value behind a decimal point and a decimal comma', () => {
    expect(assertionRelation('Die Brüstung ist 0.500 m hoch', 'Die Brüstung ist 0,5 m hoch')).not.toBe('corrected')
  })
})
