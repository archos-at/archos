import { describe, expect, it } from 'vitest'
import { correctedText, initialsOf, slipsToBeginningOf } from './spelling'

const NAMES = ['Brandschutzkonzept', 'Grundriss', 'EG', 'EP', '01', 'Lageplan', 'Baubeschreibung', 'Übersicht', 'Bescheid', 'MA37']

describe('correctedText', () => {
  it.each([
    ['Brandschutzkonzpet', 'Brandschutzkonzept'],
    ['Lageplann', 'Lageplan'],
    ['Grudnriss EG', 'Grundriss EG'],
    ['Baubeschriebung', 'Baubeschreibung'],
    ['Uebersihct', 'Übersicht'],
    ['Brandshutz', 'Brandschutzkonzept'],
  ])('%s becomes %s', (typed, meant) => {
    expect(correctedText(typed, NAMES)).toBe(meant)
  })

  it.each(['Aufzug', 'Grundriss', 'Grundr', 'EB', 'EP-01', 'Statik', ''])('leaves „%s“ alone', (typed) => {
    expect(correctedText(typed, NAMES)).toBeNull()
  })
})

describe('initialsOf', () => {
  it('names the first letters a corrected word may have, umlauts included, and none for words too short to correct', () => {
    expect(initialsOf('Uebersihct Grudnriss EG')).toEqual(['u', 'ü', 'g'])
    expect(initialsOf('EG 1')).toEqual([])
  })
})

describe('slipsToBeginningOf', () => {
  it('counts a swapped pair once and an unfinished word not at all', () => {
    expect(slipsToBeginningOf('plna', 'plan')).toBe(1)
    expect(slipsToBeginningOf('grund', 'grundriss')).toBe(0)
  })
})
