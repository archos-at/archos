import { describe, expect, it } from 'vitest'
import { ServiceUnavailableError } from '@/lib/api/errors'
import { mergedRows, type Part } from './merged-rows'

const file = (path: string, modified = '2026-01-01T00:00:00.000Z') => ({ path, modified })
const answer = (files: object[], over: object = {}): Part => ({ path: '/server/Any', answer: { files, total: files.length, complete: true, ...over } })

describe('one answer from several linked folders', () => {
  it('pages through them without a gap and without a row twice', () => {
    const [left, right] = [['a', 'b', 'c'], ['d', 'e']].map((names) => names.map((name) => file(name)))
    const pageAt = (offset: number) => {
      const upTo = (rows: object[]) => answer(rows.slice(0, offset + 2), { total: rows.length, ...(rows.length > offset + 2 ? { complete: false, next_offset: offset + 2 } : {}) })
      return mergedRows('files', [upTo(left), upTo(right)], { offset, limit: 2, newestFirst: false })
    }
    const seen: string[] = []
    let offset: number | undefined = 0
    while (offset !== undefined) {
      const page = pageAt(offset)
      expect(page.total).toBe(5)
      seen.push(...(page.files as { path: string }[]).map(({ path }) => path))
      expect(page.complete).toBe(page.next_offset === undefined)
      offset = page.next_offset as number | undefined
    }
    expect(seen).toEqual(['a', 'b', 'c', 'd', 'e'])
  })

  it('puts the newest first over all of them', () => {
    const merged = mergedRows('files', [answer([file('old', '2020-01-01T00:00:00Z')]), answer([file('new', '2026-01-01T00:00:00Z')])], { offset: 0, limit: 10, newestFirst: true })
    expect(merged.files).toMatchObject([{ path: 'new' }, { path: 'old' }])
  })

  it('names the folder that did not answer and what was not searched, and is not complete', () => {
    const merged = mergedRows(
      'files',
      [
        answer([file('a')], { searched: 3, without_text: { count: 1, paths: ['s1'] }, not_read_yet: { count: 0, paths: [] } }),
        answer([], { searched: 4, without_text: { count: 2, paths: ['s2', 's3'] }, partly_read: { count: 1, paths: ['p1'] }, not_read_yet: { count: 0, paths: [] } }),
        { path: '/server/Archiv', refused: new ServiceUnavailableError('The server is away.') },
      ],
      { offset: 0, limit: 10, newestFirst: false }
    )
    expect(merged).toMatchObject({ complete: false, searched: 7, without_text: { count: 3, paths: ['s1', 's2', 's3'] }, partly_read: { count: 1, paths: ['p1'] }, unopened: ['/server/Archiv'], not_answered: [{ path: '/server/Archiv', reason: 'The server is away.' }] })
  })

  it('says which folder has more than fits in one answer, and never calls that complete', () => {
    const rows = Array.from({ length: 5 }, (_, at) => file(`a${at}`))
    const large = answer(rows, { total: 40, complete: false, next_offset: 5 })
    const seen = [0, 4, 8].map((offset) => mergedRows('files', [large, answer([file('b')])], { offset, limit: 4, newestFirst: false }))
    expect(seen.map(({ next_offset }) => next_offset)).toEqual([4, undefined, undefined])
    expect(seen.slice(1)).toMatchObject([{ total: 41, complete: false, cut_short: ['/server/Any'] }, { complete: false, cut_short: ['/server/Any'] }])
  })

  it('is not complete while files wait to be read', () => {
    expect(mergedRows('files', [answer([], { not_read_yet: { count: 4, paths: ['w'] } }), answer([])], { offset: 0, limit: 10, newestFirst: false }).complete).toBe(false)
  })
})
