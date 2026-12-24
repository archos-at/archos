/**
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest'
import { intakeFact } from '@/lib/project-intake/fact-names'
import { deriveProfileSuggestions, renderProfileSuggestions } from './profile'
import type { BimModelSummary, BimStorey } from './types'

function storey(name: string, elevation: number | null, elementCount = 20): BimStorey {
  return { globalId: `s-${name}`, expressId: 1, name, elevation, elementCount }
}

function summary(storeys: BimStorey[], spaces = 12): BimModelSummary {
  return {
    schema: 'IFC4',
    header: {
      name: null,
      timeStamp: null,
      author: [],
      organization: [],
      preprocessorVersion: null,
      originatingSystem: null,
      description: [],
    },
    units: { length: null, area: null, volume: null },
    projectName: null,
    siteName: null,
    buildingNames: [],
    storeys,
    spatial: null,
    typeCounts: {},
    propertySetNames: [],
    quantitySetNames: [],
    materialNames: [],
    totals: { entities: 0, elements: 200, spaces, storeys: storeys.length },
    quantityTotals: { netFloorAreaM2: null, grossFloorAreaM2: null, netVolumeM3: null },
    health: null,
    parseMs: 1,
    fileSizeBytes: 1,
    truncatedAt: null,
  }
}

const HOUSE = [
  storey('Kellergeschoss', -2.85),
  storey('Erdgeschoss', 0),
  storey('1. Obergeschoss', 3),
  storey('2. Obergeschoss', 6),
]

function suggestion(input: ReturnType<typeof deriveProfileSuggestions>, name: string) {
  return input.find((entry) => entry.name === name)
}

describe('deriveProfileSuggestions', () => {
  it('counts a storey at exactly 0 as above ground', () => {
    const derived = deriveProfileSuggestions({ summary: summary(HOUSE), spaceNames: [] })
    expect(suggestion(derived, 'storeys_above_ground')?.value).toBe(3)
    expect(suggestion(derived, 'storeys_below_ground')?.value).toBe(1)
  })

  it('drops to medium confidence when some storeys have no elevation', () => {
    const derived = deriveProfileSuggestions({
      summary: summary([...HOUSE, storey('Dachgeschoss', null)]),
      spaceNames: [],
    })
    expect(suggestion(derived, 'storeys_above_ground')?.confidence).toBe('medium')
  })

  it('omits the storey counts entirely when nothing is placed', () => {
    const derived = deriveProfileSuggestions({
      summary: summary([storey('Erdgeschoss', null)]),
      spaceNames: [],
    })
    expect(suggestion(derived, 'storeys_above_ground')).toBeUndefined()
    expect(suggestion(derived, 'escape_level_m')).toBeUndefined()
  })

  it('reads the escape level from the highest OCCUPIED storey, in metres', () => {
    const derived = deriveProfileSuggestions({
      summary: summary([...HOUSE, storey('Dachebene', 12, 0)]),
      spaceNames: [],
    })
    expect(suggestion(derived, 'escape_level_m')?.value).toBe(6)
  })

  it('never claims better than medium confidence on the escape level, and says what it is measured from', () => {
    const derived = deriveProfileSuggestions({ summary: summary(HOUSE), spaceNames: [] })
    expect(suggestion(derived, 'escape_level_m')?.confidence).toBe('medium')
    expect(suggestion(derived, 'escape_level_m')?.evidence).toContain('nicht vom Gelände')
  })

  it('reads the uses from the room names', () => {
    const derived = deriveProfileSuggestions({
      summary: summary(HOUSE),
      spaceNames: ['WE 01 Wohnzimmer', 'WE 01 Schlafzimmer', 'WE 02 Küche', 'Flur', 'Technik'],
    })
    expect(suggestion(derived, 'uses')?.value).toEqual(['residential'])
  })

  it('ignores circulation and service rooms', () => {
    const derived = deriveProfileSuggestions({
      summary: summary(HOUSE),
      spaceNames: ['Kellerabteil Lager', 'Technikraum Lager', 'Garage Lager', 'Abstellraum 1', 'Abstellraum 2'],
    })
    expect(suggestion(derived, 'uses')).toBeUndefined()
  })

  it('says nothing of a use one room is named for, because one room is a coincidence', () => {
    const derived = deriveProfileSuggestions({
      summary: summary(HOUSE),
      spaceNames: ['Büro', 'Raum 1', 'Raum 2', 'Raum 3'],
    })
    expect(suggestion(derived, 'uses')).toBeUndefined()
  })

  it('names every use enough rooms are named for, most rooms first, as a mixed-use building has them', () => {
    const derived = deriveProfileSuggestions({
      summary: summary(HOUSE),
      spaceNames: ['Wohnzimmer', 'Schlafzimmer', 'Büro 1', 'Büro 2', 'Büro 3', 'Lagerhalle'],
    })
    expect(suggestion(derived, 'uses')?.value).toEqual(['office', 'residential'])
  })

  it('offers no count of use units: a room count is not one', () => {
    const derived = deriveProfileSuggestions({ summary: summary(HOUSE, 12), spaceNames: [] })
    expect(derived.map((entry) => entry.name)).not.toContain('use_units')
  })

  it('suggests each fact under the intake’s name, in the form the workspace reads it, with a value the intake takes', () => {
    const derived = deriveProfileSuggestions({
      summary: summary(HOUSE),
      spaceNames: ['Wohnzimmer', 'Schlafzimmer', 'Büro 1', 'Büro 2'],
    })
    expect(derived.map((entry) => entry.name).sort()).toEqual(['escape_level_m', 'storeys_above_ground', 'storeys_below_ground', 'uses'])
    for (const entry of derived) {
      const fact = intakeFact(entry.name)
      expect(entry.key, entry.name).toBe(`${entry.name}@bldgN`)
      if (fact.value.type === 'number') expect(entry.value, entry.name).toEqual(expect.any(Number))
      if (fact.value.type === 'list_of') {
        const options = fact.value.options
        expect(Array.isArray(entry.value), entry.name).toBe(true)
        for (const use of entry.value as string[]) expect(options, entry.name).toContain(use)
      }
    }
  })

  it('carries evidence on every suggestion', () => {
    const derived = deriveProfileSuggestions({
      summary: summary(HOUSE),
      spaceNames: ['Wohnzimmer', 'Schlafzimmer'],
    })
    expect(derived.length).toBeGreaterThan(0)
    for (const entry of derived) {
      expect(entry.evidence.length).toBeGreaterThan(0)
    }
  })
})

describe('renderProfileSuggestions', () => {
  it('puts the value, the confidence and the evidence on one line each', () => {
    const rendered = renderProfileSuggestions(
      deriveProfileSuggestions({ summary: summary(HOUSE), spaceNames: [] })
    )
    expect(rendered.split('\n')[0]).toMatch(/^storeys_above_ground@bldgN = 3 \(high\) — /)
  })
})
