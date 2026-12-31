import { describe, expect, it } from 'vitest'
import { likelyProjects } from './likely-project'

const PROJECTS = ['2024-017 Lindengasse 12', 'Lindengasse Dachausbau', '2019-004 Seestadt Baufeld C', 'Kindergarten Mühlgasse', 'Bürohaus am Kanal'].map((name) => ({ id: name, name }))
const likely = (folder: string) => likelyProjects(folder, PROJECTS).map(({ projectName }) => projectName)

describe('the project a folder probably belongs to', () => {
  it('has its number, however it is written, then its name', () => {
    expect(likely('2024_017 Lindengasse')).toEqual(['2024-017 Lindengasse 12', 'Lindengasse Dachausbau'])
    expect(likely('2024.017')).toEqual(['2024-017 Lindengasse 12'])
  })

  it('has its name, with umlauts written out, by whole words', () => {
    expect(likely('Kindergarten Muehlgasse')[0]).toBe('Kindergarten Mühlgasse')
    expect(likely('KIGA_Mühlgasse')[0]).toBe('Kindergarten Mühlgasse')
    expect(likely('Mühlgase')).toEqual([])
  })

  it('is not one with another number, nor any at all when nothing speaks for it', () => {
    expect(likely('2023_099 Lindengasse')).not.toContain('2024-017 Lindengasse 12')
    expect(likely('Buchhaltung 2024')).toEqual([])
    expect(likely('')).toEqual([])
  })

  it('takes the year a folder lies in for part of its number', () => {
    const inYear = (folder: string, ...above: string[]) => likelyProjects(folder, [{ id: 'a', name: '2024-017 Lindengasse 12' }, { id: 'b', name: '24-031 Zubau' }], above).map(({ projectId, because }) => [projectId, because])
    expect(inYear('017 Linden', 'Projekte', '2024')).toEqual([['a', 'number']])
    expect(inYear('31 Kogler', 'Projekte', '2024')).toEqual([])
    expect(inYear('031 Kogler', 'Projekte', '2024')).toEqual([['b', 'number']])
    expect(inYear('017 Linden', 'Projekte', '2023')).toEqual([])
    expect(inYear('Haus 017', 'Projekte', '2024')).toEqual([])
  })

  it('is sure only by its number or its whole name: whoever is in the project sees the folder from then on', () => {
    const sure = (folder: string, project: string) => likelyProjects(folder, [{ id: project, name: project }])[0]?.sure ?? false
    expect(sure('2024_017 Lindengasse', '2024-017 Lindengasse 12')).toBe(true)
    expect(sure('2024_017', '2024-017 Lindengasse 12')).toBe(true)
    expect(sure('2024_017 Wohnhaus Lindengasse', 'Wohnhaus Lindengasse')).toBe(true)
    expect(sure('Kindergarten Muehlgasse', 'Kindergarten Mühlgasse')).toBe(true)
    expect(sure('2014_006 Lindengasse Dachausbau', 'Wohnhaus Lindengasse')).toBe(false)
    expect(sure('Lindengasse Angebot Nachbar', 'Wohnhaus Lindengasse')).toBe(false)
    expect(sure('Lindengasse 14', 'Lindengasse 12')).toBe(false)
    expect(sure('Haus 7', 'Haus 9')).toBe(false)
    expect(sure('2024_017 Pfarrhof', '2024-017 Lindengasse 12')).toBe(false)
  })

  it('is the job in the same house, also where one name shortens a word of the other, and never next door', () => {
    const [attic, house] = ['Dachgeschoßausbau Lindengasse 12', 'Wohnhaus Lindengasse']
    const at = (folder: string) => likelyProjects(folder, [attic, house].map((name) => ({ id: name, name })))
    expect(at('2025_008 Lindengasse 12 Dachausbau').map(({ projectName, sure }) => [projectName, sure])).toEqual([[attic, false], [house, false]])
    expect(at('2025_008 Lindengasse 12 Dachausbau')[0].score).toBeGreaterThan(0.8)
    expect(likelyProjects('Mühlgasse', [{ id: 'a', name: 'Mühlfeldgasse' }])[0]?.score ?? 0).toBeLessThan(0.5)
    expect(at('Lindengasse 14 Dachausbau').map(({ projectName }) => projectName)).not.toContain(attic)
    expect(at('Lindengasse 12-14')[0].projectName).toBe(attic)
    expect(at('Lindengasse Angebot Nachbar').find(({ projectName }) => projectName === attic)?.score ?? 0).toBeLessThan(0.5)
  })

  it('is told with a score from 0 to 1, the likeliest first', () => {
    const scores = likelyProjects('2024_017 Lindengasse 12', PROJECTS).map(({ score }) => score)
    expect(scores[0]).toBeGreaterThan(0.95)
    expect(scores).toEqual(scores.toSorted((one, other) => other - one))
  })
})
