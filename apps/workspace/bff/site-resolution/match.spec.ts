/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { onlyStreetOf } from './match'

const street = (streetKey: string, placeKeys = ['geras']) => ({ streetKey, placeKeys })

describe('a street typed shorter than the register names it', () => {
  it('is the one street so named in the place', () => {
    expect(onlyStreetOf([street('waldweghollabrunn', ['hollabrunn'])], 'waldweg', ['hollabrunn'])).toBe('waldweghollabrunn')
    expect(onlyStreetOf([street('waldweghollabrunn'), street('waldweghollabrunn')], 'waldweg', null)).toBe('waldweghollabrunn')
  })

  it('is nothing when two streets fit, or the place does not', () => {
    expect(onlyStreetOf([street('waldwegnord'), street('waldwegsued')], 'waldweg', null)).toBeNull()
    expect(onlyStreetOf([street('waldweghollabrunn', ['hollabrunn'])], 'waldweg', ['geras'])).toBeNull()
  })

  it('never stands for a prefix under three letters, as in "S 1, 3753 Geras"', () => {
    expect(onlyStreetOf([street('schulgasse')], 's', null)).toBeNull()
    expect(onlyStreetOf([street('schulgasse')], 'sc', ['geras'])).toBeNull()
  })
})
