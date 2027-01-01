import { describe, expect, it } from 'vitest'
import { otherProjectNamed } from './leading-number'

const HERE = { id: 'here', name: '2023_014 Mühlfeldgasse' }
const LINDENGASSE = { id: 'linden', name: '2024_017 Lindengasse 12' }
const POSTAL = { id: 'postal', name: '10115 Berlin Gartenhaus' }
const SHORT = { id: 'short', name: '101 Dachausbau' }
const ALL = [HERE, LINDENGASSE, POSTAL, SHORT]

const named = (path: string, projects = ALL, current = HERE) => otherProjectNamed(path.split('/'), current, projects)?.id ?? null

describe('the other project a file names', () => {
  it.each([
    '2024_017_S-101_D.pdf',
    '2024-017 Einreichplan.pdf',
    '24-017 Einreichplan.pdf',
    '2024_017_101_EG.pdf',
    '2024_017 Lindengasse/Pläne/EG.pdf',
  ])('is told by the number that begins %s', (path) => {
    expect(named(path)).toBe('linden')
  })

  it('is told by a number without a year only beside a word of its name', () => {
    expect(named('10115_Lageplan.pdf')).toBeNull()
    expect(named('10115_Gartenhaus_Lageplan.pdf')).toBe('postal')
  })

  it.each([
    ['the number of this project', '2023_014_EG.pdf'],
    ['both numbers', '2024_017 Lindengasse/2023_014_EG.pdf'],
    ['this project’s number further on', '2024_017 zu 2023_014.pdf'],
    ['the other number not at its beginning', 'Referenz 2024_017.pdf'],
    ['a number no project has', '2024_018_EG.pdf'],
    ['a longer number', '2024_0171_EG.pdf'],
    ['a short number, as sheets have', '101_EG.pdf'],
    ['only a name', 'Lindengasse 12.pdf'],
    ['no number', 'EG.pdf'],
  ])('is nobody for a file with %s', (_, path) => {
    expect(named(path)).toBeNull()
  })

  it.each(['2024_05_17 Protokoll.pdf', '17.05.2024 Protokoll.pdf', '2024-05 Rechnung.pdf', '20240517 Protokoll.pdf', '240517 Protokoll.pdf'])('is nobody for the date in %s', (path) => {
    const dated = ['2024_05', '20240517', '240517', '2024_05_17', '17.05.2024'].map((number) => ({ id: number, name: `${number} Protokoll` }))
    expect(named(path, [HERE, ...dated])).toBeNull()
  })

  it('is nobody where two projects carry the number, or this one carries it too', () => {
    const twin = { id: 'twin', name: '2024-017 Lindengasse Hof' }
    expect(named('2024_017_EG.pdf', [...ALL, twin])).toBeNull()
    expect(named('2024_017_EG.pdf', [...ALL, twin], twin)).toBeNull()
  })
})
