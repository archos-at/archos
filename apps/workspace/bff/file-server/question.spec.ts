import { describe, expect, it } from 'vitest'
import { browsingOf, pathsAsked, toolArguments } from './question'

describe('a question of files-browse as the server’s tool takes it', () => {
  it('leaves out what nobody asked for', () => {
    const untouched = { how: 'grep', path: '/server/', pattern: 'T04', mode: 'exact', output_mode: 'files_with_matches', context: 0, stemmed: false, shelf: 'project', glob: null, offset: null }
    expect(toolArguments('grep', untouched)).toEqual({ pattern: 'T04' })
  })

  it('looks for files in everything below, unless a depth is named', () => {
    expect(toolArguments('list', { added_since: '2026-01-01', sort: 'newest' })).toEqual({ depth: 20, changed_since: '2026-01-01', sort: 'newest' })
    expect(toolArguments('list', { name_contains: 'S-101', depth: 2 })).toEqual({ name_contains: 'S-101', depth: 2 })
    expect(toolArguments('list', { sort: 'folder' })).toEqual({ sort: 'name' })
  })

  it('gives as many lines around a hit as the server has, when more were asked for', () => {
    expect(toolArguments('grep', { pattern: 'T04', context: 8 })).toEqual({ pattern: 'T04', context: 3 })
    expect(toolArguments('grep', { pattern: 'T04', context: 2 })).toEqual({ pattern: 'T04', context: 2 })
  })

  it('takes one page as a number', () => {
    expect(toolArguments('read', { pages: 3 })).toEqual({ pages: '3' })
  })

  it.each([
    ['list', { doc_class: 'plan' }, '`doc_class`'],
    ['read', { clause: '3.5' }, '`clause`'],
    ['grep', { pattern: 'x', stemmed: true }, '`stemmed`'],
    ['glob', {}, 'pattern'],
    ['list', { limit: 9000 }, 'limit'],
    ['read', { pages: 'alle' }, 'pages'],
  ] as const)('says what %s cannot do with %o', (how, asked, named) => {
    expect(() => toolArguments(how, asked)).toThrow(named)
  })

  it('says what stands in for tree and revisions', () => {
    expect(() => browsingOf('tree')).toThrow('`list` with `depth`')
    expect(() => browsingOf('revisions')).toThrow('names and dates')
    expect(() => browsingOf('x')).toThrow('list, glob, grep or read')
  })

  it('takes path and paths together, each once and as written', () => {
    expect(pathsAsked({ path: '/server/a ', paths: ['/server/a', '/server/b', '/server/a', ''] })).toEqual(['/server/a ', '/server/a', '/server/b'])
  })
})
