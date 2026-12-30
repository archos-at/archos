import { describe, expect, it } from 'vitest'
import { namesHold } from './name-match'

describe('namesHold', () => {
  it.each(['Grundriss EG', 'EG Grundriss', 'index c grundriss', 'grundriss pdf'])('finds a plan by its words in any order: %s', (typed) => {
    expect(namesHold(['EG_Grundriss_Index_C.pdf'], typed)).toBe(true)
  })

  it('needs every word', () => {
    expect(namesHold(['EG_Grundriss_Index_C.pdf'], 'Grundriss OG')).toBe(false)
  })

  it('takes a short word only where a word of the name starts', () => {
    expect(namesHold(['Beleg_Grundriss.pdf'], 'Grundriss EG')).toBe(false)
    expect(namesHold(['Grundriss (EG).pdf'], 'EG Grundriss')).toBe(true)
    expect(namesHold(['EG_Grundriss_Index_B.pdf'], 'Grundriss C')).toBe(false)
  })

  it('takes a single letter only as a word of its own, and typed on as part of the name', () => {
    expect(namesHold(['Schnitt_B-B_Ansicht.pdf'], 'Schnitt A')).toBe(false)
    expect(namesHold(['A-A_Schnitt.pdf'], 'Schnitt A')).toBe(true)
    expect(namesHold(['Schnitt_Achse_3.pdf'], 'Schnitt A')).toBe(true)
  })

  it('still finds one piece of a name anywhere in it', () => {
    expect(namesHold(['Beleg.pdf'], 'eg')).toBe(true)
    expect(namesHold(['Dachgeschoß_Übersicht.pdf'], 'geschoss ueber')).toBe(true)
  })

  it('takes the words from all the names a thing goes by', () => {
    expect(namesHold(['A-101.pdf', 'Grundriss'], 'Grundriss A-101')).toBe(true)
  })

  it('finds an umlaut typed out, a decomposed name and an accent left away', () => {
    expect(namesHold(['Straße Pläne'], 'PLAENE strasse')).toBe(true)
    expect(namesHold(['Pläne'.normalize('NFD')], 'Pläne')).toBe(true)
    expect(namesHold(['Café Entwürfe'], 'cafe')).toBe(true)
  })

  it('finds nothing for nothing', () => {
    expect(namesHold(['Plan.pdf'], ' _ ')).toBe(false)
  })
})
