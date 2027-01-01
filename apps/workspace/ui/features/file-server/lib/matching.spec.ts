import { describe, expect, it } from 'vitest'
import type { FolderToLink } from '@/lib/file-server/wire'
import { changedLast, chosenProject, holdsProjects, linksToMake, openFolders, outOfSight, possibleFor, possibleProject, projectFrom, projectsToMake, suggestedProject, withLinks } from './matching'

const folder = (name: string, more: Partial<FolderToLink> = {}): FolderToLink => ({
  folder: `Projekte/${name}`,
  name,
  files: 12,
  modified: null,
  linkedTo: [],
  likely: [],
  holds: null,
  ...more,
})
const NOW = Date.parse('2026-12-28T12:00:00Z')
const daysAgo = (days: number): string => new Date(NOW - days * 24 * 3_600_000).toISOString()
const likely = (projectId: string, score: number): FolderToLink['likely'][number] => ({ projectId, projectName: `Projekt ${projectId}`, score, because: 'name', sure: score >= 0.75 })

describe('what the press takes along unseen', () => {
  it('is what the search hides and what lies in another folder, never a row that is there', () => {
    const folders = [folder('Lände', { likely: [likely('a', 0.9)] }), folder('Mühlgasse', { likely: [likely('b', 0.9)] })]
    const choices = new Map([['Archiv/Pfarrhof', { id: 'c', name: 'Pfarrhof' }]])
    const links = linksToMake(folders, choices)
    expect(outOfSight(links, folders, choices, '')).toEqual(['Archiv/Pfarrhof'])
    expect(outOfSight(links, folders, choices, 'lände')).toEqual(['Projekte/Mühlgasse', 'Archiv/Pfarrhof'])
    expect(outOfSight(links, folders, choices, 'mühl')).toEqual(['Projekte/Lände', 'Archiv/Pfarrhof'])
  })
})

describe('the suggestion', () => {
  it('is the likeliest project, in whatever order they come', () => {
    expect(suggestedProject(folder('A', { likely: [likely('b', 0.8), likely('a', 0.9)] }))?.id).toBe('a')
  })

  it('is one folder for each project: none where it has one or two fit as well, else the better one', () => {
    const suggested = (scores: number[], links: Parameters<typeof withLinks>[1] = []) =>
      withLinks(scores.map((score, at) => folder(`${at}`, { likely: [likely('a', score)] })), links).map((one) => suggestedProject(one)?.id ?? null)
    expect(suggested([0.9])).toEqual(['a'])
    expect(suggested([0.9], [{ folder: 'L', projectId: 'a', projectName: 'A', missing: false }])).toEqual([null])
    expect(suggested([0.9, 0.9])).toEqual([null, null])
    expect(suggested([0.8, 0.9])).toEqual([null, 'a'])
  })

  it('is only a question where a name is merely alike', () => {
    const alike = folder('2014_006 Lindengasse Dachausbau', { likely: [likely('a', 0.56)] })
    expect(suggestedProject(alike)).toBeNull()
    expect(linksToMake([alike], new Map())).toEqual([])
    expect(possibleProject(alike)?.id).toBe('a')
    expect(possibleProject(folder('A', { likely: [likely('a', 0.9)] }))).toBeNull()
    expect(possibleProject(folder('A', { likely: [likely('a', 0.4)] }))).toBeNull()
  })

  it('asks no more about a project that has its folder, unless a number says so', () => {
    const [own, alike] = [folder('A', { likely: [likely('a', 0.9)] }), folder('B', { likely: [likely('a', 0.6)] })]
    const asked = (folders: FolderToLink[], links: Parameters<typeof withLinks>[1] = []) => withLinks(folders, links).map((one) => possibleProject(one)?.id ?? null)
    expect(asked([alike])).toEqual(['a'])
    expect(asked([own, alike]), 'the other one is certain').toEqual([null, null])
    expect(asked([alike], [{ folder: 'L', projectId: 'a', projectName: 'A', missing: false }])).toEqual([null])
    expect(asked([folder('C', { likely: [{ ...likely('a', 0.8), because: 'number', sure: false }] })], [{ folder: 'L', projectId: 'a', projectName: 'A', missing: false }])).toEqual(['a'])
  })

  it('names the one folder worth asking about to its project, not one that fits another better', () => {
    const [better, worse, others] = [folder('A', { likely: [likely('a', 0.7)] }), folder('B', { likely: [likely('a', 0.55)] }), folder('C', { likely: [likely('b', 0.74), likely('a', 0.5)] })]
    expect(possibleFor('a', [worse, others, better])).toBe(better)
    expect(possibleFor('a', [better, { ...better, folder: 'Archiv/A' }])).toBeNull()
    expect(possibleFor('a', [better, folder('D', { likely: [likely('b', 0.74), likely('a', 0.72)] })])).toBeNull()
    expect(possibleFor('a', [{ ...better, linkedTo: [{ projectId: 'z', projectName: 'Z' }] }])).toBeNull()
  })

  it('is missing where two are equally likely or none is likely enough', () => {
    expect(suggestedProject(folder('A', { likely: [likely('a', 0.8), likely('b', 0.8)] }))).toBeNull()
    expect(suggestedProject(folder('A', { likely: [likely('a', 0.3)] }))).toBeNull()
  })

  it('gives way to what the person says, also when they leave the folder out', () => {
    const one = folder('A', { likely: [likely('a', 0.9)] })
    expect(chosenProject(one, new Map())?.id).toBe('a')
    expect(chosenProject(one, new Map([[one.folder, null]]))).toBeNull()
    expect(chosenProject(one, new Map([[one.folder, { id: 'z', name: 'Z' }]]))?.id).toBe('z')
  })
})

describe('the views', () => {
  const linked = folder('L', { linkedTo: [{ projectId: 'l', projectName: 'L' }], likely: [likely('l', 0.9)] })
  const suggested = folder('S', { likely: [likely('s', 0.9)] })
  const unknown = folder('U')

  it('leave the linked out, and part those without a suggestion from the rest', () => {
    expect(openFolders([linked, suggested, unknown], NOW)).toEqual({ suggested: [suggested], others: [unknown], lately: [], sorting: [] })
  })

  it('keep a year or an archive apart, whose projects are listed themselves', () => {
    const year = folder('2024', { holds: 12, modified: daysAgo(1) })
    const views = openFolders([year, unknown], NOW)
    expect([views.others, views.sorting]).toEqual([[unknown], [year]])
  })

  it('have what was worked on last on top, and what is no project below', () => {
    const [old, recent, today] = [folder('2015_001 Alt', { modified: daysAgo(3_000) }), folder('2026_002 Neu', { modified: daysAgo(40) }), folder('2026_004 Heute', { modified: daysAgo(0) })]
    const [books, never] = [folder('Buchhaltung', { modified: daysAgo(0) }), folder('2020_009 Leer')]
    const { others, lately } = openFolders([books, old, never, recent, today], NOW)
    expect(others).toEqual([today, recent, old, never, books])
    expect(lately).toEqual([today, recent])
  })

  it('have at most five that changed last, and none that only sorts', () => {
    const many = [1, 2, 3, 4, 5, 6].map((days) => folder(`F${days}`, { modified: daysAgo(days) }))
    expect(changedLast([folder('2024', { holds: 3, modified: daysAgo(0) }), folder('Leer'), ...many.toReversed()])).toEqual(many.slice(0, 5))
  })

  it('take names without numbers for projects where the office has no numbers', () => {
    const [house, templates] = [folder('Haus Kogler', { modified: daysAgo(3) }), folder('_Vorlagen', { modified: daysAgo(1) })]
    expect(openFolders([templates, house, folder('Zubau Steiner')], NOW).lately).toEqual([house])
  })

  it('follow the links as they are now, not as the listing came', () => {
    const now = withLinks([linked, suggested], [{ folder: suggested.folder, projectId: 's', projectName: 'S', missing: false }])
    expect(now.map(({ linkedTo }) => linkedTo)).toEqual([[], [{ projectId: 's', projectName: 'S' }]])
  })

  it('open a shared folder that holds projects, not one that is a project', () => {
    expect([linked, suggested, unknown].map(holdsProjects)).toEqual([false, false, true])
  })
})

describe('one press', () => {
  it('links what is suggested or picked, here and in folders looked into before, and nothing twice', () => {
    const linked = folder('L', { linkedTo: [{ projectId: 'l', projectName: 'L' }] })
    const suggested = folder('S', { likely: [likely('s', 0.9)] })
    const left = folder('X', { likely: [likely('x', 0.9)] })
    const choices = new Map([
      [left.folder, null],
      ['Archiv/Alt', { id: 'alt', name: 'Alt' }],
      [suggested.folder, { id: 's', name: 'S' }],
    ])
    expect(linksToMake([linked, suggested, left], choices).map(({ folder: at, project }) => [at, project.id])).toEqual([
      ['Projekte/S', 's'],
      ['Archiv/Alt', 'alt'],
    ])
  })

  it('makes one project from two folders of one name, and none where one is there already', () => {
    const [here, there] = [folder('2026_002 Neu'), { ...folder('2026_002 Neu'), folder: 'Archiv/2026_002 Neu' }]
    const existing = { folder: 'Projekte/S', project: { id: 's', name: 'S' } }
    expect(projectsToMake([existing, ...[here, there].map((one) => ({ folder: one.folder, project: projectFrom(one) }))])).toEqual(['2026_002 Neu'])
  })
})
