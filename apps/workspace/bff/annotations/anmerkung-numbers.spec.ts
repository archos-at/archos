// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { CHANGE_NUMBERS_FROM, numbersAfter } from './anmerkung-numbers'

const taken = { anmerkung: 7, change: null, anmerkungen: 6, changes: 0 }

describe('numbersAfter', () => {
  it('numbers Anmerkungen after the highest one and changes apart, so a change takes no Anmerkung number', () => {
    const numberOf = numbersAfter(taken, [], 500)
    if (numberOf === 'limit') throw new Error('within the limit')
    expect([numberOf({ kind: 'defect' }), numberOf({ kind: 'change' }), numberOf({ kind: 'hint' })]).toEqual([
      8,
      CHANGE_NUMBERS_FROM + 1,
      9,
    ])
  })

  it('starts at 1 on a document with none, and goes on after the highest change', () => {
    const numberOf = numbersAfter({ anmerkung: '3', change: '1000004', anmerkungen: '3', changes: '4' }, [], 500)
    if (numberOf === 'limit') throw new Error('within the limit')
    expect(numberOf({ kind: 'change' })).toBe(1_000_005)
    const fresh = numbersAfter(undefined, [], 500)
    expect(fresh === 'limit' ? null : fresh({ kind: 'defect' })).toBe(1)
  })

  it('holds Anmerkungen and changes each to the limit on its own', () => {
    expect(numbersAfter({ ...taken, anmerkungen: 500 }, [{ kind: 'change' }], 500)).not.toBe('limit')
    expect(numbersAfter({ ...taken, anmerkungen: 500 }, [{ kind: 'defect' }], 500)).toBe('limit')
    expect(numbersAfter({ ...taken, changes: 500 }, [{ kind: 'change' }], 500)).toBe('limit')
  })
})
