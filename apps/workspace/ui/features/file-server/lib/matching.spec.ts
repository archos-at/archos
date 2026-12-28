import { describe, expect, it } from 'vitest'
import type { FolderToLink } from '@/lib/file-server/wire'
import { chosenProject, holdsProjects, isOpenIn, linksToMake, matchesQuery, suggestedProject, withLinks } from './matching'

const folder = (name: string, more: Partial<FolderToLink> = {}): FolderToLink => ({
  folder: `Projekte/${name}`,
  name,
  files: 12,
  modified: null,
  linkedTo: [],
  likely: [],
  ...more,
})
const likely = (projectId: string, score: number): FolderToLink['likely'][number] => ({ projectId, projectName: `Projekt ${projectId}`, score })

describe('the suggestion', () => {
  it('is the likeliest project, in whatever order they come', () => {
    expect(suggestedProject(folder('A', { likely: [likely('b', 0.6), likely('a', 0.9)] }))?.id).toBe('a')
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
    const all = [linked, suggested, unknown]
    expect(all.filter((one) => isOpenIn(one, 'open'))).toEqual([suggested, unknown])
    expect(all.filter((one) => isOpenIn(one, 'unmatched'))).toEqual([unknown])
  })

  it('follow the links as they are now, not as the listing came', () => {
    const now = withLinks([linked, suggested], [{ folder: suggested.folder, projectId: 's', projectName: 'S' }])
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
})

describe('the search', () => {
  it('finds by parts of the folder or the project, without accents or case', () => {
    expect(matchesQuery('pläne linden', '2024_017 Lindengasse', 'PLANE')).toBe(true)
    expect(matchesQuery('berg', '2024_017 Lindengasse', 'Lindengasse')).toBe(false)
  })
})
