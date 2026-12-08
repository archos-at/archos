/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { houseKey, placeKey, streetKey } from './normalize'
import { rankAddresses, rankStreets } from './ranking'
import { looseReadings } from './readings'
import type { RegisterRow, StreetRow } from './store'

const RELEASE = { id: 'release', register: 'at-bev', referenceDate: '2026-04-01', attribution: 'BEV' }

function street(streetName: string, postcode: string, municipalityName: string, addressCount: number): StreetRow {
  return {
    release: RELEASE,
    streetKey: streetKey(streetName),
    postcode,
    municipalityCode: postcode,
    streetName,
    municipalityName,
    localityName: municipalityName,
    placeKeys: [placeKey(municipalityName)],
    addressCount,
  }
}

function address(streetName: string, houseNumber: string, postcode: string, municipalityName: string): RegisterRow & { streetKey: string } {
  return {
    release: RELEASE,
    addressId: `${streetName}-${houseNumber}-${postcode}`,
    municipalityCode: postcode,
    municipalityName,
    localityName: municipalityName,
    postcode,
    streetName,
    houseNumber,
    houseKey: houseKey(houseNumber),
    streetKey: streetKey(streetName),
    placeKeys: [placeKey(municipalityName)],
  }
}

const first = (typed: string) => looseReadings(typed)[0]
const names = (rows: readonly StreetRow[]) => rows.map((row) => `${row.streetName} ${row.postcode}`)
const labels = (rows: readonly RegisterRow[]) => rows.map((row) => `${row.streetName} ${row.houseNumber} ${row.postcode}`)

describe('ranking street suggestions', () => {
  const rows = [
    street('Hauptstraße', '2340', 'Mödling', 900),
    street('Hauptplatz', '8700', 'Leoben', 40),
    street('Hauptplatz', '4020', 'Linz', 60),
    street('Haupt', '9999', 'Nirgendwo', 1),
  ]

  it('puts the street named exactly first, then the larger streets', () => {
    expect(names(rankStreets(rows, first('Haupt'), 8))).toEqual(['Haupt 9999', 'Hauptstraße 2340', 'Hauptplatz 4020', 'Hauptplatz 8700'])
  })

  it('puts the street in the typed place before the same street elsewhere', () => {
    expect(names(rankStreets(rows, first('Hauptplatz, Leoben'), 8)).slice(0, 2)).toEqual(['Hauptplatz 8700', 'Hauptplatz 4020'])
  })

  it('puts the street with the typed postcode before the same street elsewhere', () => {
    expect(names(rankStreets(rows, first('Hauptplatz, 8700'), 8))[0]).toBe('Hauptplatz 8700')
  })

  it('keeps at most the limit', () => {
    expect(rankStreets(rows, first('Haupt'), 2)).toHaveLength(2)
  })
})

describe('ranking address suggestions', () => {
  const rows = [
    address('Hauptplatz', '10', '8700', 'Leoben'),
    address('Hauptplatz', '1', '4020', 'Linz'),
    address('Hauptplatz', '1', '8700', 'Leoben'),
    address('Hauptplatz', '1a', '8700', 'Leoben'),
    address('Hauptplatzweg', '1', '8700', 'Leoben'),
  ]

  it('puts the typed address in the typed place first', () => {
    expect(labels(rankAddresses(rows, first('Hauptplatz 1 Leoben'), 8))).toEqual([
      'Hauptplatz 1 8700',
      'Hauptplatz 1 4020',
      'Hauptplatz 1a 8700',
      'Hauptplatz 10 8700',
      'Hauptplatzweg 1 8700',
    ])
  })

  it('reads the postcode as narrowing, whichever end it is typed at', () => {
    expect(labels(rankAddresses(rows, first('Hauptplatz 1 4020 Linz'), 1))).toEqual(['Hauptplatz 1 4020'])
  })
})
