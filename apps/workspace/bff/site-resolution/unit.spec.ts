/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { behindHyphen, isUnit, splitUnit, unitOnRow } from './unit'

describe('the unit after a house number', () => {
  it.each([
    ['Waldweg 28/2, 2020 Hollabrunn', 'Waldweg 28, 2020 Hollabrunn', '/2'],
    ['Waldweg 28/2 Hollabrunn', 'Waldweg 28 Hollabrunn', '/2'],
    ['Waldweg 28/2/5, 2020 Hollabrunn', 'Waldweg 28, 2020 Hollabrunn', '/2/5'],
    ['Waldweg 28 / 2', 'Waldweg 28', '/2'],
    ['Waldweg 28 Stiege 2 Top 5, 2020 Hollabrunn', 'Waldweg 28, 2020 Hollabrunn', ' Stiege 2 Top 5'],
    ['Waldweg 28/Top 3, Hollabrunn', 'Waldweg 28, Hollabrunn', '/Top 3'],
    ['Waldweg 28 Stg. 2 Tür 4', 'Waldweg 28', ' Stg. 2 Tür 4'],
    ['Waldweg 28 Whg 7 Hollabrunn', 'Waldweg 28 Hollabrunn', ' Whg 7'],
    ['Waldweg 28a/2, 2020 Hollabrunn', 'Waldweg 28a, 2020 Hollabrunn', '/2'],
    ['Herrengasse 16 Graz Top 4', 'Herrengasse 16 Graz', ' Top 4'],
    ['Herrengasse 16, Stiege 2 Top 4, 8010 Graz', 'Herrengasse 16, 8010 Graz', ' Stiege 2 Top 4'],
    ['Hauptstraße 3-5/2, 8010 Graz', 'Hauptstraße 3-5, 8010 Graz', '/2'],
  ])('%s', (typed, line, unit) => {
    expect(splitUnit(typed)).toEqual({ line, unit })
  })

  it.each([['Waldweg 28, 2020 Hollabrunn'], ['Waldweg 28a, 2020 Hollabrunn'], ['Hauptplatz 1 8700 Leoben'], ['Dallein GNR 310/4, 3753 Geras'], ['Stiegengasse 4, 1060 Wien'], ['1090 Wien, An der Stiege 4']])(
    'leaves %s as it is',
    (typed) => {
      expect(splitUnit(typed)).toEqual({ line: typed, unit: null })
    }
  )

  it('knows a unit typed on its own', () => {
    expect(['/2', '/2/5', ' Stiege 2 Top 5', 'Top 3', '/Top 3'].every(isUnit)).toBe(true)
    expect(['', '0', 'a', ', 2020'].some(isUnit)).toBe(false)
  })

  it('keeps the unit on a building row, and drops it where the register holds the whole number', () => {
    expect(unitOnRow('28', '28/2', '/2')).toBe('/2')
    expect(unitOnRow('28/2', '28/2', '/2')).toBeNull()
    expect(unitOnRow('28', '28', null)).toBeNull()
  })

  it('reads what follows a hyphen as the door, unless it can be the other end of a range', () => {
    expect(behindHyphen('28-2')).toEqual({ building: '28', unit: '/2' })
    expect(behindHyphen('3a-12')).toEqual({ building: '3a', unit: '/12' })
    expect(behindHyphen('12-16')).toEqual({ building: '12', unit: null })
    expect(behindHyphen('28')).toBeNull()
  })
})
