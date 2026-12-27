/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { nameOfDomain, readableDomain, searchVector, wantedBy } from './words'

describe('the words an entry is found by', () => {
  it('tells what it is called from what it says about itself', () => {
    expect(searchVector(['Example Files'], 'Finds files')).toBe("'example':1A 'files':2A 'examplefiles':3A 'finds':4 'files':5")
  })

  it('takes a domain without the ending it shares with others, as people write it', () => {
    expect(searchVector(['Compute', nameOfDomain('compute.example.co.uk')], '')).toBe("'compute':1A 'compute':2A 'example':3A 'computeexample':4A")
    expect(searchVector([nameOfDomain('mine.vercel.app')], '')).toBe("'mine':1A")
    expect(searchVector([nameOfDomain('xn--mller-kva.de')], '')).toBe("'mueller':1A")
  })
})

describe('what a query looks for', () => {
  it('is beginnings of words, whatever stands between them, or the name written as one word', () => {
    expect(wantedBy('Über  setzen!')).toEqual({
      domains: [],
      label: 'uebersetzen',
      words: { named: "('ueber':*A & 'setzen':*A) | 'uebersetzen':*A", anywhere: "('ueber':* & 'setzen':*) | 'uebersetzen':*" },
    })
    expect(wantedBy('Notion')?.words).toEqual({ named: "'notion':*A", anywhere: "'notion':*" })
    expect(wantedBy("ab' | !c:*")?.words.anywhere).toBe("('ab':* & 'c':*) | 'abc':*")
  })

  it('is whole words where it is letters alone, since each begins a good part of all words', () => {
    expect(wantedBy('c #')?.words).toEqual({ named: "'c':A", anywhere: "'c'" })
    expect(wantedBy('a b')?.words).toEqual({ named: "('a':A & 'b':A) | 'ab':A", anywhere: "('a' & 'b') | 'ab'" })
  })

  it.each([
    ['notion.so', ['notion.so'], 'notion', "'notion':A"],
    ['https://WWW.Example.co.uk/start?x=1', ['www.example.co.uk', 'example.co.uk'], 'example', "'example':A"],
    ['mcp.good-example.com', ['mcp.good-example.com', 'good-example.com'], 'goodexample', "('good':A & 'example':A) | 'goodexample':A"],
    ['müller.de', ['xn--mller-kva.de'], 'mueller', "'mueller':A"],
    ['mcp.xn--mller-kva.de', ['mcp.xn--mller-kva.de', 'xn--mller-kva.de'], 'mueller', "'mueller':A"],
    ['mine.vercel.app', ['mine.vercel.app'], 'mine', "'mine':A"],
  ])('is a service of that name and nothing that only mentions it for the domain %s', (query, domains, label, words) => {
    expect(wantedBy(query)).toEqual({ domains, label, words: { named: words, anywhere: words } })
  })

  it('is words where only a dot looks like a domain', () => {
    expect(wantedBy('node.js')).toMatchObject({ domains: [], words: { anywhere: "('node':* & 'js':*) | 'nodejs':*" } })
  })

  it('is nothing for a query without letters or digits', () => {
    expect(wantedBy(' –!? ')).toBeNull()
  })
})

describe('a domain as a person reads it', () => {
  it.each([
    ['example.com', 'example.com'],
    ['xn--mller-kva.de', 'müller.de'],
    ['xn--80ak6aa92e.com', 'xn--80ak6aa92e.com'],
    ['xn--oogle-wmc.com', 'xn--oogle-wmc.com'],
  ])('is %s for %s, spelled out only where no letter can pass for another', (stored, read) => expect(readableDomain(stored)).toBe(read))
})
