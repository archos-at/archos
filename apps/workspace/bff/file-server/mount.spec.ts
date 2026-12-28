import { describe, expect, it } from 'vitest'
import { mountNames, placeOf } from './mount'

const named = (...names: string[]) => names.map((name) => ({ name }))

describe('the linked folders as places under /server/', () => {
  it('are called by their own last name, and numbered when two are alike on any server', () => {
    expect(mountNames(['Projekte/Lindengasse', 'Archiv/lindengasse', 'Archiv', 'Alt/Lindengasse'])).toEqual(['Lindengasse', 'lindengasse (2)', 'Archiv', 'Lindengasse (3)'])
  })

  it('never give a numbered name to two folders', () => {
    expect(mountNames(['a/Pläne (2)', 'b/Pläne', 'c/Pläne'])).toEqual(['Pläne (2)', 'Pläne', 'Pläne (3)'])
  })

  it('are found in any spelling of accents and case, the exact one first', () => {
    const [upper, lower] = named('PLÄNE', 'pläne')
    expect(placeOf('/server/pla\u0308ne/Schnitte/S-101.pdf', [upper, lower])).toEqual({ mounted: lower, below: 'Schnitte/S-101.pdf' })
    expect(placeOf('/server/Pläne', [upper])).toEqual({ mounted: upper, below: '' })
  })

  it.each(['/server/Pläne/../Buchhaltung', '/server/Pläne/a/../../b', '/server/Pläne\\..\\b', '/server/Anders', '/project/Pläne', ''])('lead nowhere for %s', (path) => {
    expect(placeOf(path, named('Pläne'))).toBeNull()
  })

  it.each(['/server', '/server/', '//server//'])('lie together in %s', (path) => {
    expect(placeOf(path, named('Pläne'))).toBe('root')
  })
})
