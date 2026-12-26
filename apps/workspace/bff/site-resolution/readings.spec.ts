/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { addressReadings, looseReadings } from './readings'

const reading = (
  street: string,
  houseNumber: string | null,
  postcode: string | null,
  place: string | null,
  statedCountry: string | null = null,
  unit: string | null = null
) => ({ street, houseNumber, postcode, place, statedCountry, unit })

describe('reading a line typed without commas', () => {
  it.each([
    ['Hauptplatz 1 Leoben', reading('Hauptplatz', '1', null, 'Leoben')],
    ['Stephansplatz 1 Wien', reading('Stephansplatz', '1', null, 'Wien')],
    ['Hauptplatz 1 8700 Leoben', reading('Hauptplatz', '1', '8700', 'Leoben')],
    ['Mariahilfer Straße 12a Wien', reading('Mariahilfer Straße', '12a', null, 'Wien')],
    ['Hauptplatz 1, 8700 Leoben', reading('Hauptplatz', '1', '8700', 'Leoben')],
    ['Hauptplatz, 8700 Leoben', reading('Hauptplatz', null, '8700', 'Leoben')],
    ['Hauptplatz 1 Leoben Österreich', reading('Hauptplatz', '1', null, 'Leoben', 'AT')],
    ['Waldweg 28/2 Hollabrunn', reading('Waldweg', '28', null, 'Hollabrunn', null, '/2')],
    ['Waldweg 28/2, 2020 Hollabrunn', reading('Waldweg', '28', '2020', 'Hollabrunn', null, '/2')],
    ['Waldweg Hollabrunn 28/2, 2020 Hollabrunn', reading('Waldweg Hollabrunn', '28', '2020', 'Hollabrunn', null, '/2')],
    ['Waldweg 28 Stiege 2 Top 5 Hollabrunn', reading('Waldweg', '28', null, 'Hollabrunn', null, ' Stiege 2 Top 5')],
    ['Waldweg28-2', reading('Waldweg', '28-2', null, null)],
    ['waldweg28top2', reading('waldweg', '28', null, null, null, ' top 2')],
    ['Waldweg 28 – 2, 2020-Hollabrunn', reading('Waldweg', '28-2', '2020', 'Hollabrunn')],
    ['Waldweg 28, 2020 Hollabrunn', reading('Waldweg', '28', '2020', 'Hollabrunn')],
  ])('%s', (typed, expected) => {
    expect(looseReadings(typed)[0]).toEqual(expected)
  })

  it('reads a place written first, after its postcode, by trying each split', () => {
    expect(looseReadings('8700 Leoben Hauptplatz 1')).toEqual([
      reading('Leoben Hauptplatz', '1', '8700', null),
      reading('Hauptplatz', '1', '8700', 'Leoben'),
    ])
  })

  it('takes a few letters as the start of a street', () => {
    expect(looseReadings('Haupt')).toEqual([reading('Haupt', null, null, null)])
  })

  it('tries a street and place without a number both whole and split', () => {
    expect(looseReadings('Hauptplatz Leoben')).toEqual([reading('Hauptplatz Leoben', null, null, null), reading('Hauptplatz', null, null, 'Leoben')])
  })

  it('offers no more than four readings', () => {
    expect(looseReadings('Sankt Johann im Pongau Hauptstraße 1').length).toBeLessThanOrEqual(4)
  })

  it('reads nothing from an empty line', () => {
    expect(looseReadings('   ')).toEqual([])
  })
})

describe('the readings an address is resolved by', () => {
  it('tries the strict parse first, then the loose readings with a house number', () => {
    const readings = addressReadings('Hauptplatz 1 Leoben')
    expect(readings[0]).toMatchObject({ street: 'Hauptplatz', houseNumber: '1' })
    expect(readings).toContainEqual(expect.objectContaining({ street: 'Hauptplatz', houseNumber: '1', place: 'Leoben' }))
  })

  it('finds the split of a place written first', () => {
    expect(addressReadings('8700 Leoben Hauptplatz 1')).toContainEqual(
      expect.objectContaining({ street: 'Hauptplatz', houseNumber: '1', postcode: '8700', place: 'Leoben' })
    )
  })

  it('keeps a comma line to the one reading it always had', () => {
    expect(addressReadings('Herrengasse 16, 8010 Graz')).toEqual([
      { street: 'Herrengasse', houseNumber: '16', doorless: null, postcode: '8010', place: 'Graz', statedCountry: null },
    ])
  })

  it('resolves the building and keeps the unit beside it', () => {
    expect(addressReadings('Waldweg 28/2 Hollabrunn')).toContainEqual(
      expect.objectContaining({ street: 'Waldweg', houseNumber: '28/2', doorless: '28', place: 'Hollabrunn' })
    )
  })

  it('falls back to the building for a slash number outside the unit forms', () => {
    expect(addressReadings('Waldweg 28/2-3, 2020 Hollabrunn')[0]).toMatchObject({ houseNumber: '28/2-3', doorless: '28' })
  })

  it('needs a house number to resolve an address', () => {
    expect(addressReadings('Hauptplatz Leoben')).toEqual([])
  })
})
