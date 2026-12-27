// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { searchFolderOf, searchWithinOf, withSearchWithin } from './search-within'

describe('where a search looks', () => {
  it('looks over the whole shelf unless the reader chose the folder they stand in', () => {
    expect(searchWithinOf(new URLSearchParams('folder=plans'))).toBe('shelf')
    expect(searchFolderOf(new URLSearchParams('folder=plans'))).toBeNull()
    expect(searchFolderOf(new URLSearchParams('folder=plans&within=folder'))).toBe('plans')
  })

  it('has no folder to keep to at the root, whatever the choice', () => {
    expect(searchFolderOf(new URLSearchParams('within=folder'))).toBeNull()
  })

  it('writes the choice into the address, and drops it for the whole shelf', () => {
    expect(withSearchWithin(new URLSearchParams('folder=plans'), 'folder').toString()).toBe('folder=plans&within=folder')
    expect(withSearchWithin(new URLSearchParams('folder=plans&within=folder'), 'shelf').toString()).toBe('folder=plans')
  })
})
