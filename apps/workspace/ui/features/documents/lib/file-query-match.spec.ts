import { describe, expect, it } from 'vitest'
import type { FileItem } from '../file-types'
import { fileMatchesQuery } from './file-query-match'

const file = (over: Partial<FileItem>): FileItem => ({ id: 'd', filename: 'Bodengutachten_3.pdf', ...over }) as FileItem
const same = (tag: string) => tag

describe('fileMatchesQuery', () => {
  it.each(['Bodengutachten 3', 'bodengutachten-3', 'Bodengutachten_3.pdf', 'gutachten 3 pdf'])('finds the file by „%s“, however the words are joined', (query) => {
    expect(fileMatchesQuery(file({}), query, same)).toBe(true)
  })

  it('takes one word from the name and another from a tag', () => {
    expect(fileMatchesQuery(file({ filename: 'A-101_EG.pdf', tags: ['Grundriss'] }), 'Grundriss EG', same)).toBe(true)
  })

  it('finds an umlaut typed out', () => {
    expect(fileMatchesQuery(file({ filename: 'Dachgeschoß_Übersicht.pdf' }), 'dachgeschoss uebersicht', same)).toBe(true)
  })

  it('leaves out a file whose name only shares a word', () => {
    expect(fileMatchesQuery(file({ filename: 'Bodengutachten_4.pdf' }), 'Bodengutachten 3', same)).toBe(false)
  })
})
