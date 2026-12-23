/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { domainWords, searchVector, wordQueriesOf } from './words'

describe('the words the directory is searched by', () => {
  it('tells what an entry is called from what it says about itself', () => {
    expect(searchVector('Example Files', 'Finds files')).toBe("'example':1A 'files':2A 'finds':3 'files':4")
  })

  it('takes a domain without the ending it shares with others', () => {
    expect(searchVector(domainWords('compute.example.co.uk'), '')).toBe("'compute':1A 'example':2A")
    expect(searchVector(domainWords('mine.vercel.app'), '')).toBe("'mine':1A 'vercel':2A")
  })

  it('reads a query as beginnings of words, whatever stands between them', () => {
    expect(wordQueriesOf('Über  setzen!')).toEqual({ named: "'ueber':*A & 'setzen':*A", anywhere: "'ueber':* & 'setzen':*" })
    expect(wordQueriesOf("ab' | !c:*")).toEqual({ named: "'ab':*A & 'c':*A", anywhere: "'ab':* & 'c':*" })
  })

  it('takes letters alone for whole words, since each begins a good part of all words', () => {
    expect(wordQueriesOf('c #')).toEqual({ named: "'c':A", anywhere: "'c'" })
    expect(wordQueriesOf('a b')).toEqual({ named: "'a':A & 'b':A", anywhere: "'a' & 'b'" })
  })

  it('has none for a query without letters or digits', () => {
    expect(wordQueriesOf(' –!? ')).toBeNull()
  })
})
