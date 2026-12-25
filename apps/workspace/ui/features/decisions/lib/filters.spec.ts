import { describe, expect, it } from 'vitest'
import { decisionFixture as decision, waitingFixture } from './decision-fixture'
import { filterChoices, isFiltering, matchesFilters, NO_FILTERS, type DecisionFilters } from './filters'

const TODAY = '2026-12-25'
const log = [
  decision(1, 'Zink', { topic: 'Dach', decidedOn: '2026-12-20' }),
  decision(2, 'Blech', { topic: 'Dach', appliesTo: 'Haus B', decidedOn: '2025-03-01', decidedByName: 'Moser' }),
  waitingFixture(3, 'Eiche', { topic: 'Böden', appliesTo: 'Haus A', decidedOn: null, createdAt: '2026-12-24T10:00:00.000Z' }),
  decision(4, 'Kupfer', { topic: 'Dach', standing: 'replaced', decidedOn: '2025-01-01' }),
]
const shown = (filters: Partial<DecisionFilters>): number[] => log.filter((one) => matchesFilters(one, { ...NO_FILTERS, ...filters }, TODAY)).map(({ number }) => number)

describe('matchesFilters', () => {
  it('widens within a group and narrows across groups', () => {
    expect(shown({ topic: ['Dach', 'Böden'] })).toEqual([1, 2, 3])
    expect(shown({ topic: ['Dach', 'Böden'], standing: ['unconfirmed'] })).toEqual([3])
  })
  it('shows for a part also what holds for the whole project', () => {
    expect(shown({ part: ['Haus B'] })).toEqual([1, 2])
  })
  it('shows what is replaced only to somebody who asks for it', () => {
    expect(shown({ topic: ['Dach'] })).toEqual([1, 2])
    expect(shown({ standing: ['replaced'] })).toEqual([4])
  })
  it('counts from the day of the decision, else from the day it was written down', () => {
    expect(shown({ when: ['last7'] })).toEqual([1, 3])
    expect(shown({ when: ['2025'] })).toEqual([2])
  })
})

it('offers only words that lead somewhere', () => {
  const { topic, standing, decider, part } = filterChoices(log)
  expect({ topic, standing, decider, part }).toEqual({ topic: ['Böden', 'Dach'], standing: ['confirmed', 'unconfirmed', 'replaced'], decider: ['Anna', 'Moser'], part: ['Haus A', 'Haus B'] })
  expect(isFiltering(NO_FILTERS)).toBe(false)
})
