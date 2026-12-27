import { describe, expect, it } from 'vitest'
import { readNamedPages } from './named-pages'

type Entry = { title: string; dest: string | number[] | null }

const book = (numPages: number, outline: Entry[] | null) =>
  ({
    numPages,
    getOutline: async () => outline,
    getDestination: async (name: string) => (name.startsWith('p') ? [Number(name.slice(1))] : null),
    getPageIndex: async (ref: number) => ref,
    getPage: async (page: number) => ({ getViewport: () => ({ width: 600, height: page * 100, scale: 1 }) }),
  }) as unknown as Parameters<typeof readNamedPages>[0]

describe('the names of a document’s pages', () => {
  it('are its bookmarks where every page has exactly one, and come with each page’s own size', async () => {
    expect(await readNamedPages(book(2, [{ title: 'Raumbuch ', dest: [0] }, { title: 'Kosten', dest: 'p1' }]))).toEqual({
      names: ['Raumbuch', 'Kosten'],
      sizes: [
        { width: 600, height: 100 },
        { width: 600, height: 200 },
      ],
    })
  })

  it.each([
    ['chapters that skip pages', book(3, [{ title: 'A', dest: [0] }, { title: 'B', dest: [2] }])],
    ['two chapters on one page', book(2, [{ title: 'A', dest: [0] }, { title: 'B', dest: [0] }])],
    ['a bookmark that leads nowhere', book(2, [{ title: 'A', dest: [0] }, { title: 'B', dest: null }])],
    ['a bookmark without a word', book(2, [{ title: 'A', dest: [0] }, { title: ' ', dest: [1] }])],
    ['a document of one page', book(1, [{ title: 'A', dest: [0] }])],
    ['a document without bookmarks', book(2, null)],
  ])('are not read out of %s', async (_, doc) => {
    expect(await readNamedPages(doc)).toBeNull()
  })
})
