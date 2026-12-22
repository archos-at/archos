import { describe, expect, test } from 'bun:test'
import { evaluateDecisionTable } from '../../../workspace/bff/base-knowledge/rulesets/decision-table'
import data from '../data/building-class.json'
import copy from '../i18n/pages/building-class'
import { classify, EXAMPLE_BUILDING, factsOf, fromQuery, POSITIONS, requirementColumn, stepsTo, toQuery, type Building } from './building-class'
import { decide } from './decision-table'

const building = (changes: Partial<Building>): Building => ({
  position: 'freestanding',
  accessThreeSides: true,
  storeys: 2,
  escapeLevel: 3.2,
  grossFloorArea: 180,
  dwellings: 1,
  businesses: 0,
  unitOver400: false,
  ...changes,
})

function* everyBuilding(): Generator<Building> {
  for (const position of POSITIONS)
    for (const accessThreeSides of [true, false])
      for (const storeys of [1, 3, 4, 7])
        for (const escapeLevel of [0, 7, 7.01, 11, 11.01, 22, 22.01])
          for (const grossFloorArea of [400, 401, 800, 801])
            for (const [dwellings, businesses] of [[0, 1], [1, 0], [2, 0], [1, 1], [0, 2], [3, 0]])
              for (const unitOver400 of [true, false])
                yield { position, accessThreeSides, storeys, escapeLevel, grossFloorArea, dwellings, businesses, unitOver400 }
}

describe('the class a building gets', () => {
  test.each(data.examples)('the ruleset’s own example %#', ({ facts, expect: expected }) => {
    expect(decide(data, facts)).toBe(expected.then)
  })

  test('is the one the workspace gives the same building', () => {
    const different = [...everyBuilding()].filter((candidate) => {
      const facts = factsOf(candidate)
      const result = evaluateDecisionTable(data as never, facts as never)
      return result.status !== 'decided' || result.then !== decide(data, facts)
    })
    expect(different).toEqual([])
  })

  test.each([
    ['a house with two flats', { dwellings: 2 }, 'GK1'],
    ['a house with a flat and an office', { dwellings: 1, businesses: 1 }, 'GK2'],
    ['a terrace of six houses', { position: 'terraced', dwellings: 6, grossFloorArea: 960 }, 'GK2'],
    ['a free-standing block of flats up to 800 m²', { dwellings: 6, grossFloorArea: 790 }, 'GK2'],
    ['the same block built against its neighbour', { dwellings: 6, grossFloorArea: 790, position: 'attached' }, 'GK3'],
    ['four storeys of small flats', { storeys: 4, escapeLevel: 9.6, dwellings: 9, grossFloorArea: 1240 }, 'GK4'],
    ['four storeys with one large office among them', { storeys: 4, escapeLevel: 9.6, businesses: 2, grossFloorArea: 1240, unitOver400: true }, 'GK5'],
    ['a floor above 22 m', { storeys: 9, escapeLevel: 24 }, 'high_rise'],
  ] as const)('%s', (_, changes, expected) => {
    expect(classify(building(changes))).toBe(expected)
  })
})

describe('the way to the class', () => {
  test('ends at the class itself and names what failed before it', () => {
    const steps = stepsTo(building({ dwellings: 6, grossFloorArea: 790, position: 'attached' }))
    expect(steps.map((step) => step.id)).toEqual(['GK1', 'GK2', 'GK3'])
    expect(steps[0].criteria.filter((criterion) => !criterion.met).map((criterion) => criterion.key)).toEqual([
      'building_position',
      'gfa_above_ground',
      'use_units+uses',
    ])
    expect(steps[2].criteria.every((criterion) => criterion.met)).toBe(true)
  })

  test('has a sentence for every criterion, in both languages', () => {
    const keys = new Set(stepsTo(building({ storeys: 9, escapeLevel: 20 })).flatMap((step) => step.criteria.map((criterion) => criterion.key)))
    for (const locale of ['de', 'en'] as const) {
      expect([...keys].filter((key) => !(key in copy[locale].result.criteria))).toEqual([])
    }
  })
})

describe('the requirements that follow', () => {
  test('class 5 splits at six storeys', () => {
    expect(requirementColumn(building({ storeys: 6, escapeLevel: 16 }))).toBe('GK5_low')
    expect(requirementColumn(building({ storeys: 7, escapeLevel: 19 }))).toBe('GK5_high')
  })

  test('a building above 22 m has none in this table', () => {
    expect(requirementColumn(building({ storeys: 9, escapeLevel: 24 }))).toBeNull()
  })
})

describe('a shared address', () => {
  test('gives the building back', () => {
    const shared = building({ position: 'terraced', accessThreeSides: false, escapeLevel: 6.85, unitOver400: true })
    expect(fromQuery(toQuery(shared))).toEqual(shared)
  })

  test('reads a decimal comma and ignores nonsense', () => {
    expect(fromQuery('f=6,4&g=-3&p=boat').escapeLevel).toBe(6.4)
    expect(fromQuery('f=6,4&g=-3&p=boat').storeys).toBe(EXAMPLE_BUILDING.storeys)
    expect(fromQuery('f=6,4&g=-3&p=boat').position).toBe(EXAMPLE_BUILDING.position)
  })
})
