// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { foldName, foldersMatching } from './folder-query-match'

const folders = [
  { id: 'a', parentId: null, name: 'Pläne' },
  { id: 'b', parentId: 'a', name: 'Grundrisse Planung' },
  { id: 'c', parentId: null, name: 'Bescheide' },
  { id: 'd', parentId: 'c', name: 'Planänderung' },
  { id: 'e', parentId: null, name: 'Café Entwürfe' },
]

describe('foldName', () => {
  it('spells umlauts and ß the way fold_german does, in lower case', () => {
    expect(foldName('Straße ÄÖÜ')).toBe('strasse aeoeue')
  })

  it('folds a decomposed name like a composed one and drops other accents', () => {
    expect(foldName('Pläne')).toBe(foldName('Pläne'))
    expect(foldName('Café')).toBe('cafe')
  })
})

describe('foldersMatching', () => {
  it('finds folders by name whatever the case or the umlaut spelling', () => {
    expect(foldersMatching(folders, 'PLAENE', null).map((folder) => folder.id)).toEqual(['a'])
    expect(foldersMatching(folders, 'plan', null).map((folder) => folder.id)).toEqual(['b', 'd'])
    expect(foldersMatching(folders, 'cafe', null).map((folder) => folder.id)).toEqual(['e'])
  })

  it('keeps to the subtree of the folder searched in, leaving that folder out', () => {
    expect(foldersMatching(folders, 'pl', 'a').map((folder) => folder.id)).toEqual(['b'])
  })

  it('reads spaces, hyphens, underscores and dots in a name as the same break', () => {
    const named = [{ id: 'x', parentId: null, name: '03_Pläne-Einreichung' }]
    expect(foldersMatching(named, '03 plaene einreichung', null)).toHaveLength(1)
  })

  it('finds nothing for an empty query', () => {
    expect(foldersMatching(folders, '  ', null)).toEqual([])
  })
})
