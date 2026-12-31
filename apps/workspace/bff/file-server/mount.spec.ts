import { describe, expect, it } from 'vitest'
import { freeName, placeOf, stepsOf } from './mount'
import type { FileServerPlatform } from './wire'

const on = (platform: FileServerPlatform, ...names: string[]) => names.map((name) => ({ name, server: { platform } }))

describe('the linked folders as places under /server/', () => {
  it('get a number only when another folder has the name, in any case', () => {
    expect(freeName('Lindengasse', new Set())).toBe('Lindengasse')
    expect(freeName('Lindengasse', new Set(['lindengasse', 'archiv']))).toBe('Lindengasse (2)')
    expect(freeName('Pläne', new Set(['pläne', 'pläne (2)']))).toBe('Pläne (3)')
  })

  it('are found in any spelling of accents and case, the exact one first', () => {
    const [upper, lower] = on('windows', 'PLÄNE', 'pläne')
    expect(placeOf('/server/pla\u0308ne/Schnitte/S-101.pdf', [upper, lower])).toEqual({ mounted: lower, below: 'Schnitte/S-101.pdf' })
    expect(placeOf('/server/Pläne', [upper])).toEqual({ mounted: upper, below: '' })
  })

  it('take a backslash for a step on Windows, and for a letter of a name elsewhere', () => {
    const [share] = on('windows', 'Pläne')
    expect(placeOf('/server/Pläne\\Schnitte\\S-101.pdf', [share])).toEqual({ mounted: share, below: 'Schnitte/S-101.pdf' })
    for (const platform of ['linux', 'macos'] as const) {
      const [folder] = on(platform, 'Pläne')
      expect(placeOf('/server/Pläne/Plan 1\\2.pdf', [folder])).toEqual({ mounted: folder, below: 'Plan 1\\2.pdf' })
    }
  })

  it('keep the spaces around a name', () => {
    const [folder] = on('linux', 'Pläne ')
    expect(placeOf('/server/Pläne / Alt.pdf ', [folder])).toEqual({ mounted: folder, below: ' Alt.pdf ' })
    expect(placeOf('/server/Pläne/Alt.pdf', [folder])).toBeNull()
  })

  it.each(['/server/Pläne/../Buchhaltung', '/server/Pläne/a/../../b', '/server/Pläne\\..\\b', '/server/Anders', '/project/Pläne', ''])('lead nowhere for %s', (path) => {
    expect(placeOf(path, on('windows', 'Pläne'))).toBeNull()
  })

  it.each(['/server', '/server/', '//server//'])('lie together in %s', (path) => {
    expect(placeOf(path, on('windows', 'Pläne'))).toBe('root')
  })

  it('never lead out of where they start', () => {
    expect(stepsOf('Projekte\\..\\Buchhaltung', 'windows')).toBeNull()
    expect(stepsOf('Projekte/./Pläne')).toEqual(['Projekte', 'Pläne'])
  })
})
