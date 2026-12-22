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

describe('a text that is no short query', () => {
  const known = ['Brandschutzkonzept']
  it('is not corrected: more than six words, or a word longer than any name', () => {
    expect(correctedText('eins zwei drei vier fünf Brandschutzkonzpet', known)).toContain('Brandschutzkonzept')
    for (const text of ['eins zwei drei vier fünf sechs Brandschutzkonzpet', 'Brandschutzkonzpet '.repeat(1000), `Brandschutzkonzpet${'x'.repeat(40)}`]) {
      expect(correctedText(text, known)).toBeNull()
      expect(initialsOf(text)).toEqual([])
    }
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

  it('gives up early only on names that are too far off anyway', () => {
    const letters = ['a', 'b', 'c']
    const words = letters.flatMap((a) => letters.flatMap((b) => letters.flatMap((c) => letters.flatMap((d) => [a + b + c + d, a + b + c + d + a + c]))))
    for (const typed of words.slice(0, 40)) {
      for (const known of words) {
        const slips = slipsToBeginningOf(typed, known)
        const bounded = slipsToBeginningOf(typed, known, 1)
        if (slips <= 1) expect(bounded).toBe(slips)
        else expect(bounded).toBeGreaterThan(1)
      }
    }
  })
})
