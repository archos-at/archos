/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { makeProject } from '@/test-utils/db-fixtures'
import { projectsView } from './project-summary'

const named = (...names: string[]) => names.map((name, at) => makeProject({ id: `p${at + 1}`, name }))

function similarTo(nameContains: string, ...names: string[]): string[] {
  const view = projectsView(named(...names), { nameContains })
  return Array.isArray(view) ? [] : view.similar.map(({ name }) => name)
}

describe('a name search that finds nothing', () => {
  it.each([
    ['letters left out', 'Kelermangasse', 'Wohnhaus Kellermanngasse'],
    ['swapped letters', 'Holzbua', 'Holzbau Wien'],
    ['words in another order', 'Wien Holzbau', 'Holzbau Wien'],
    ['an umlaut spelled out', 'Buerohaus', 'Bürohaus Nord'],
    ['a word more', 'Projekt Kellermanngasse', 'Wohnhaus Kellermanngasse'],
  ])('names the nearest project: %s', (_label, wanted, meant) => {
    expect(similarTo(wanted, 'Schule Ost', meant)).toEqual([meant])
  })

  it('puts the nearest first and leaves out what only shares a common word', () => {
    const names = ['Haus Josef', 'Haus Kellerweg', 'Haus Kellermangasse', 'Wohnhaus Kellermanngasse']
    expect(similarTo('Haus Kelermangasse', ...names)).toEqual(['Haus Kellermangasse', 'Wohnhaus Kellermanngasse'])
  })

  it('names at most five', () => {
    expect(similarTo('Holzbua', ...Array.from({ length: 9 }, (_, at) => `Holzbau ${at}`))).toHaveLength(5)
  })

  it('stays an empty list when no name is near', () => {
    expect(projectsView(named('Schule Ost'), { nameContains: 'Kelermangasse' })).toEqual([])
  })
})

describe('a name search that finds something', () => {
  it('answers the matches alone', () => {
    expect(projectsView(named('Holzbau Wien', 'Holzbua Graz'), { nameContains: 'holzbau' })).toMatchObject([{ name: 'Holzbau Wien' }])
  })
})
