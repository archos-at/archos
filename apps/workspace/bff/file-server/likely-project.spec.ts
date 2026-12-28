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

  it('is told with a score from 0 to 1, the likeliest first', () => {
    const scores = likelyProjects('2024_017 Lindengasse 12', PROJECTS).map(({ score }) => score)
    expect(scores[0]).toBeGreaterThan(0.95)
    expect(scores).toEqual(scores.toSorted((one, other) => other - one))
  })
})
