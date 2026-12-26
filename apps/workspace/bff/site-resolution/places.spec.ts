/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { placesOf, typedPlace } from './places'
import { isNear, nearSpellings } from './spelling'
import type { PlaceRow } from './store'

const release = { id: 'r1', register: 'at-bev', referenceDate: '2026-04-01', attribution: '©' }
const row = (postcode: string, municipalityName: string, localityName: string | null, addressCount: number): PlaceRow => ({
  release,
  postcode,
  municipalityCode: municipalityName,
  municipalityName,
  localityName,
  addressCount,
})

describe('a place typed on its own', () => {
  it.each([
    ['2020 Hollabrunn', { key: 'hollabrunn', postcode: '2020', statedCountry: null }],
    ['2020-Hollabrunn', { key: 'hollabrunn', postcode: '2020', statedCountry: null }],
    ['1070', { key: null, postcode: '1070', statedCountry: null }],
    ['St. Pölten, Österreich', { key: 'sanktpolten', postcode: null, statedCountry: 'AT' }],
  ])('%s', (typed, expected) => {
    expect(typedPlace(typed)).toEqual(expected)
  })

  it('is none once a house number follows', () => {
    expect(typedPlace('Hauptplatz 1')).toBeNull()
  })
})

describe('the places offered', () => {
  const typed = (key: string | null, postcode: string | null = null) => ({ key, postcode, statedCountry: null })

  it('names a town once, with the postcode most of its addresses have', () => {
    const rows = [row('2020', 'Hollabrunn', 'Hollabrunn', 900), row('2014', 'Hollabrunn', 'Breitenwaida', 100)]
    expect(placesOf(rows, typed('hollabrunn'))).toMatchObject([{ name: 'Hollabrunn', postcode: '2020', addressCount: 1000, exact: true }])
  })

  it('leaves the postcode open where a city has many', () => {
    const rows = ['1010', '1070', '1220'].map((postcode) => row(postcode, 'Wien', 'Wien,Innere Stadt', 100))
    expect(placesOf(rows, typed('wien'))).toMatchObject([{ name: 'Wien', postcode: null }])
  })

  it('leaves out a town that only holds a village of the typed name under another one', () => {
    const rows = [row('2014', 'Hollabrunn', 'Breitenwaida', 100), row('2014', 'Hollabrunn', 'Kleinstetteldorf', 10)]
    expect(placesOf(rows, typed('breitenwaida')).map(({ name }) => name)).toEqual(['Breitenwaida'])
  })

  it('names the village typed, not only its municipality', () => {
    expect(placesOf([row('2014', 'Hollabrunn', 'Breitenwaida', 100)], typed('breitenw'))).toMatchObject([{ name: 'Breitenwaida', municipality: 'Hollabrunn' }])
  })
})

describe('near spellings', () => {
  it.each([['stefansplatz', 'stephansplatz'], ['hauptplaz', 'hauptplatz'], ['holabrunn', 'hollabrunn'], ['neubaugase', 'neubaugasse'], ['nuebaugasse', 'neubaugasse']])(
    '%s finds %s',
    (typed, name) => {
      expect(isNear(name, typed)).toBe(true)
    }
  )

  it('does not guess from a few letters', () => {
    expect(nearSpellings('haup')).toEqual([])
    expect(isNear('herrengasse', 'hauptplaz')).toBe(false)
  })
})
